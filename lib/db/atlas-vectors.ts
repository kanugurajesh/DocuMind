import { Binary, type Collection } from "mongodb";
import { logInfo } from "../log";
import { connectToDatabase } from "./mongodb";
import type { VectorPoint, VectorStore } from "./vectors";

// Chunk text and embeddings in MongoDB, searched with Atlas Vector Search. Used
// when VECTOR_STORE=atlas. Needs Atlas or the Atlas Local image: the plain
// MongoDB image can't search vectors.

interface ChunkDoc {
  _id: string;
  vector: Binary; // 32-bit floats, a third of the size of an array of numbers
  payload: Record<string, unknown>;
}

const COLLECTION = "document_chunks";
const INDEX = "chunk_vectors";
const INDEX_TIMEOUT_MS = 120_000;
const SEARCHABLE_TIMEOUT_MS = 30_000;
const POLL_MS = 500;
const MAX_RESULTS = 10_000;

async function getChunks(): Promise<Collection<ChunkDoc>> {
  const { db } = await connectToDatabase();
  return db.collection<ChunkDoc>(COLLECTION);
}

const toBinary = (vector: number[]) =>
  Binary.fromFloat32Array(new Float32Array(vector));

async function getIndex(chunks: Collection<ChunkDoc>) {
  const [index] = await chunks.listSearchIndexes(INDEX).toArray();
  return index as
    | {
        queryable?: boolean;
        latestDefinition?: { fields?: Array<{ numDimensions?: number }> };
      }
    | undefined;
}

// Ask until the answer is yes. False when it takes too long.
async function waitFor(
  isReady: () => Promise<boolean>,
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!(await isReady())) {
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return true;
}

// Create the collection and its indexes. Safe to repeat.
async function initialize(): Promise<void> {
  const { db } = await connectToDatabase();
  const dimensions = Number(process.env.EMBEDDING_DIMENSIONS) || 768;
  const chunks = await getChunks();

  let index = await getIndex(chunks);
  if (!index) {
    await db.createCollection(COLLECTION);
    await chunks.createIndex({ "payload.userId": 1, "payload.docId": 1 });
    await chunks.createSearchIndex({
      name: INDEX,
      type: "vectorSearch",
      definition: {
        fields: [
          {
            type: "vector",
            path: "vector",
            numDimensions: dimensions,
            similarity: "cosine",
          },
          { type: "filter", path: "payload.userId" },
          { type: "filter", path: "payload.docId" },
        ],
      },
    });
    logInfo("Atlas vector index created");
  }

  const ready = await waitFor(async () => {
    index = await getIndex(chunks);
    return index?.queryable === true;
  }, INDEX_TIMEOUT_MS);
  if (!ready) throw new Error("The Atlas vector index isn't ready yet");

  // Atlas leaves vectors of another size out of the index without an error
  const indexed = index?.latestDefinition?.fields?.find(
    ({ numDimensions }) => numDimensions,
  )?.numDimensions;
  if (indexed !== dimensions) {
    throw new Error(
      `The Atlas vector index holds ${indexed}-dimension vectors but EMBEDDING_DIMENSIONS is ${dimensions}. Delete the ${COLLECTION} collection and upload the documents again.`,
    );
  }
}

async function check(): Promise<void> {
  const index = await getIndex(await getChunks());
  if (!index?.queryable) throw new Error("The Atlas vector index isn't ready");
}

async function search(
  queryVector: number[],
  userId: string,
  limit = 10,
  scoreThreshold = 0.7,
  docIds?: string[],
) {
  const chunks = await getChunks();
  const results = await chunks
    .aggregate<{ _id: string; payload: ChunkDoc["payload"]; score: number }>([
      {
        $vectorSearch: {
          index: INDEX,
          path: "vector",
          queryVector: toBinary(queryVector),
          // Compares every chunk of this one user, so none is missed
          exact: true,
          limit,
          filter: {
            "payload.userId": userId,
            ...(docIds?.length && { "payload.docId": { $in: docIds } }),
          },
        },
      },
      { $project: { payload: 1, score: { $meta: "vectorSearchScore" } } },
    ])
    .toArray();

  return results
    .map(({ _id, payload, score }) => ({
      id: _id,
      payload,
      score: 2 * score - 1, // Atlas gives (1 + cosine) / 2, Qdrant the cosine
    }))
    .filter(({ score }) => score >= scoreThreshold);
}

async function getDocumentChunks(docId: string, userId: string) {
  const chunks = await getChunks();
  const found = await chunks
    .find({ "payload.userId": userId, "payload.docId": docId })
    .toArray();
  return found
    .map(({ payload, vector }) => ({
      index: Number(payload.chunkIndex ?? 0),
      text: String(payload.text ?? ""),
      vector: Array.from(vector.toFloat32Array()),
    }))
    .sort((a, b) => a.index - b.index);
}

// Store one document's chunks
async function insert(points: VectorPoint[]): Promise<void> {
  if (points.length === 0) return;
  const chunks = await getChunks();
  await chunks.insertMany(
    points.map(({ id, vector, payload }) => ({
      _id: id,
      vector: toBinary(vector),
      payload,
    })),
  );
  logInfo("Inserted vectors", { count: points.length });

  // The index catches up in the background. Wait for it, so that a document
  // shown as completed can be found.
  const { userId, docId } = points[0].payload;
  const expected = Math.min(points.length, MAX_RESULTS);
  const searchable = await waitFor(async () => {
    const [result] = await chunks
      .aggregate<{ count: number }>([
        {
          $vectorSearch: {
            index: INDEX,
            path: "vector",
            queryVector: toBinary(points[0].vector),
            exact: true,
            limit: expected,
            filter: { "payload.userId": userId, "payload.docId": docId },
          },
        },
        { $count: "count" },
      ])
      .toArray();
    return (result?.count ?? 0) >= expected;
  }, SEARCHABLE_TIMEOUT_MS);
  // They are stored, and will be found once the index has caught up
  if (!searchable) logInfo("New vectors aren't searchable yet", { docId });
}

async function deleteByDocId(docId: string, userId: string): Promise<void> {
  const chunks = await getChunks();
  await chunks.deleteMany({
    "payload.userId": userId,
    "payload.docId": docId,
  });
}

async function deleteByUser(userId: string): Promise<void> {
  const chunks = await getChunks();
  await chunks.deleteMany({ "payload.userId": userId });
}

async function getOwners() {
  const chunks = await getChunks();
  return chunks
    .aggregate<{ docId: string; userId: string; vectors: number }>([
      {
        $group: {
          _id: { docId: "$payload.docId", userId: "$payload.userId" },
          vectors: { $sum: 1 },
        },
      },
      {
        $project: {
          _id: 0,
          docId: "$_id.docId",
          userId: "$_id.userId",
          vectors: 1,
        },
      },
    ])
    .toArray();
}

export const atlasStore: VectorStore = {
  initialize,
  check,
  search,
  getDocumentChunks,
  insert,
  deleteByDocId,
  deleteByUser,
  getOwners,
};
