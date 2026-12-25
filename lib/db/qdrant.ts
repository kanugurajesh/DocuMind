import { QdrantClient } from "@qdrant/js-client-rest";
import { logError, logInfo } from "../log";
import type { VectorOwner, VectorPoint, VectorStore } from "./vectors";

let client: QdrantClient | null = null;

export function getQdrantClient(): QdrantClient {
  if (!client) {
    const mode = process.env.QDRANT_MODE ?? "cloud";

    if (mode === "local") {
      client = new QdrantClient({ url: "http://localhost:6333" });
    } else {
      const qdrantUrl = process.env.QDRANT_URL;
      if (!qdrantUrl) {
        throw new Error(
          "QDRANT_URL environment variable is not set (required for cloud mode)",
        );
      }
      const config: any = { url: qdrantUrl };
      if (process.env.QDRANT_API_KEY) {
        config.apiKey = process.env.QDRANT_API_KEY;
      }
      client = new QdrantClient(config);
    }
  }

  return client;
}

// Health check function to test Qdrant connectivity
export async function testQdrantConnection(): Promise<boolean> {
  try {
    const client = getQdrantClient();

    // Try to get collections (lightweight operation)
    await client.getCollections();
    return true;
  } catch (error) {
    logError("Qdrant connection failed", error);
    return false;
  }
}

// Collection name for document chunks. Tests use their own, so this is read on
// each use: read once on import, a test could get the app's real collection.
export function getCollectionName(): string {
  return process.env.QDRANT_COLLECTION ?? "documind_chunks";
}

// Initialize collection with proper configuration
export async function initializeQdrantCollection() {
  const client = getQdrantClient();
  const embeddingDimensions = Number(process.env.EMBEDDING_DIMENSIONS) || 768;

  try {
    // Check if collection exists
    const collections = await client.getCollections();
    const collectionExists = collections.collections.some(
      (col) => col.name === getCollectionName(),
    );

    if (!collectionExists) {
      // Create collection
      await client.createCollection(getCollectionName(), {
        vectors: {
          size: embeddingDimensions,
          distance: "Cosine",
        },
        optimizers_config: {
          default_segment_number: 2,
        },
        replication_factor: 1,
      });

      // Create payload indexes for efficient filtering
      await client.createPayloadIndex(getCollectionName(), {
        field_name: "userId",
        field_schema: "keyword",
      });

      await client.createPayloadIndex(getCollectionName(), {
        field_name: "docId",
        field_schema: "keyword",
      });

      logInfo("Qdrant collection initialized");
    }
  } catch (error) {
    logError("Error initializing Qdrant collection", error);
    throw error;
  }
}

// Search vectors with user filtering
export async function searchVectors(
  queryVector: number[],
  userId: string,
  limit: number = 10,
  scoreThreshold: number = 0.7,
  docIds?: string[],
) {
  const client = getQdrantClient();

  const filter: any = {
    must: [
      {
        key: "userId",
        match: {
          value: userId,
        },
      },
    ],
  };

  // Add document filtering if specified
  if (docIds && docIds.length > 0) {
    filter.must.push({
      key: "docId",
      match: {
        any: docIds,
      },
    });
  }

  try {
    const { points } = await client.query(getCollectionName(), {
      query: queryVector,
      limit,
      score_threshold: scoreThreshold,
      filter,
      with_payload: true,
    });

    return points;
  } catch (error) {
    logError("Error searching vectors", error);
    throw error;
  }
}

// Get every chunk of a document in reading order, with its stored vector
export async function getDocumentChunks(
  docId: string,
  userId: string,
): Promise<Array<{ text: string; vector: number[] }>> {
  const client = getQdrantClient();
  const chunks: Array<{ index: number; text: string; vector: number[] }> = [];
  let offset: string | number | undefined;

  do {
    const page = await client.scroll(getCollectionName(), {
      filter: {
        must: [
          { key: "docId", match: { value: docId } },
          { key: "userId", match: { value: userId } },
        ],
      },
      limit: 256,
      offset,
      with_payload: true,
      with_vector: true,
    });
    for (const point of page.points) {
      chunks.push({
        index: Number(point.payload?.chunkIndex ?? 0),
        text: String(point.payload?.text ?? ""),
        vector: point.vector as number[],
      });
    }
    offset = (page.next_page_offset ?? undefined) as typeof offset;
  } while (offset !== undefined);

  return chunks.sort((a, b) => a.index - b.index);
}

// Insert vectors with user and document metadata
export async function insertVectors(vectors: VectorPoint[]): Promise<void> {
  const client = getQdrantClient();

  try {
    // Validate vector format
    for (const vector of vectors) {
      if (!vector.id) {
        throw new Error("Vector missing required id field");
      }
      if (!vector.vector || !Array.isArray(vector.vector)) {
        throw new Error(`Vector ${vector.id} missing or invalid vector field`);
      }
      if (vector.vector.length === 0) {
        throw new Error(`Vector ${vector.id} has empty vector array`);
      }
    }

    await client.upsert(getCollectionName(), {
      wait: true,
      points: vectors,
    });

    logInfo("Inserted vectors", { count: vectors.length });
  } catch (error) {
    logError("Error inserting vectors", error);
    throw error;
  }
}

// Delete a document's vectors. Throws unless they are gone, because the caller
// then removes the document record and nothing would point at what is left.
export async function deleteVectorsByDocId(
  docId: string,
  userId: string,
): Promise<void> {
  await deleteVectors([
    { key: "docId", match: { value: docId } },
    { key: "userId", match: { value: userId } },
  ]);
}

// Delete the vectors of all of a user's documents. Throws unless they are gone.
export async function deleteUserVectors(userId: string): Promise<void> {
  await deleteVectors([{ key: "userId", match: { value: userId } }]);
}

async function deleteVectors(
  must: Array<{ key: string; match: { value: string } }>,
): Promise<void> {
  const client = getQdrantClient();

  try {
    await client.delete(getCollectionName(), {
      wait: true, // otherwise Qdrant replies before deleting anything
      filter: { must },
    });
  } catch (error) {
    // No collection means nothing was ever stored. Ask Qdrant to confirm it: a
    // wrong URL or a proxy in front of a stopped server also answers 404.
    if ((error as { status?: number })?.status === 404) {
      const { exists } = await client.collectionExists(getCollectionName());
      if (!exists) return;
    }
    throw error;
  }
}

// Every document that has vectors, of all users
async function getVectorOwners(): Promise<VectorOwner[]> {
  const client = getQdrantClient();
  const owners = new Map<string, VectorOwner>();
  let offset: string | number | undefined;

  do {
    const page = await client.scroll(getCollectionName(), {
      limit: 1000,
      offset,
      with_payload: ["docId", "userId"],
      with_vector: false,
    });
    for (const { payload } of page.points) {
      const docId = String(payload?.docId);
      const userId = String(payload?.userId);
      const key = JSON.stringify([docId, userId]);
      const owner = owners.get(key) ?? { docId, userId, vectors: 0 };
      owner.vectors++;
      owners.set(key, owner);
    }
    offset = (page.next_page_offset ?? undefined) as typeof offset;
  } while (offset !== undefined);

  return [...owners.values()];
}

export const qdrantStore: VectorStore = {
  initialize: initializeQdrantCollection,
  check: () => getQdrantClient().getCollections(),
  search: searchVectors,
  getDocumentChunks,
  insert: insertVectors,
  deleteByDocId: deleteVectorsByDocId,
  deleteByUser: deleteUserVectors,
  getOwners: getVectorOwners,
};
