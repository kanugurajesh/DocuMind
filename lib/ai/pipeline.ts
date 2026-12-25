import { v4 as uuidv4 } from "uuid";
import type { Document } from "@/types/database";
import { trackUsage } from "../ai-usage";
import { getDocumentsCollection } from "../db/mongodb";
import {
  createChunkNodes,
  createDocumentNode,
  deleteDocumentGraph,
  ensureNeo4jConstraints,
  getDocumentChunkTexts,
  getDocumentEntities,
} from "../db/neo4j";
import {
  deleteVectorsByDocId,
  initializeVectorStore,
  insertVectors,
} from "../db/vectors";
import { logInfo } from "../log";
import { generateEmbeddings } from "./embeddings";
import {
  processCrossDocumentEntityResolution,
  processEntityGroups,
} from "./entities";
import {
  chunkText,
  DEFAULT_CHUNK_SIZE,
  extractTextFromFile,
  groupChunks,
  preprocessText,
} from "./processing";

// The steps of processing a document, run by workflows/process-document.ts.
// Any of them may run again after a failure, so each can safely be repeated.

// The document is gone, or going, so there is nothing left to do
export class DocumentDeletedError extends Error {
  constructor() {
    super("Processing stopped because the document was deleted");
  }
}

// Trying again would give the same result
export class UnprocessableDocumentError extends Error {}

// First and last chunk index, both included
export type ChunkRange = [first: number, last: number];

// Entity extraction makes one LLM call per group of chunks, and this many at
// once to stay within rate limits
const GROUPS_PER_BATCH = 3;

// Split the file into chunks and store them in the vector store and Neo4j. Returns the
// batches of chunks to extract entities from.
export async function storeDocument(
  docId: string,
  userId: string,
): Promise<ChunkRange[]> {
  const { filename, fileType } = await getDocument(docId, userId);
  await updateDocument(docId, userId, { processingStatus: "processing" });

  const extractedContent = await extractTextFromFile(
    `${userId}/${docId}/${filename}`,
    fileType,
  );
  await updateDocument(docId, userId, { metadata: extractedContent.metadata });

  const chunkSize = Number(process.env.MAX_CHUNK_SIZE) || DEFAULT_CHUNK_SIZE;
  const chunks = chunkText(
    preprocessText(extractedContent.text),
    chunkSize,
    50,
  );
  if (chunks.length === 0) {
    throw new UnprocessableDocumentError(
      "No text chunks generated from document",
    );
  }

  logInfo("Embedding document", { docId, chunks: chunks.length });
  const embeddings = await trackUsage(userId, "documents", () =>
    generateEmbeddings(chunks.map(({ text }) => text)),
  );

  const vectorData = chunks.map((chunk, index) => {
    const pointId = uuidv4();

    return {
      id: pointId,
      vector: embeddings[index],
      payload: {
        pointId, // Store the UUID in payload for reference
        docId,
        userId,
        chunkId: chunk.id, // Store original chunk ID in payload
        chunkIndex: chunk.chunkIndex,
        text: chunk.text,
        startPosition: chunk.startPosition,
        endPosition: chunk.endPosition,
        filename,
        createdAt: new Date().toISOString(),
      },
    };
  });

  await getDocument(docId, userId); // stop if it was deleted meanwhile
  await initializeVectorStore();
  // An earlier run may have stored some or all of this document under other
  // chunk IDs, so remove that first or its chunks would be there twice
  await deleteVectorsByDocId(docId, userId);
  await insertVectors(vectorData);

  await ensureNeo4jConstraints();
  await deleteDocumentGraph(docId, userId); // from an earlier run, as above
  await createDocumentNode(docId, userId, filename);
  await createChunkNodes(
    docId,
    userId,
    chunks.map((chunk, i) => ({
      chunkId: vectorData[i].id, // Same UUID as the stored vector
      text: chunk.text,
      chunkIndex: chunk.chunkIndex,
    })),
  );

  const groups = groupChunks(chunks);
  const batches: ChunkRange[] = [];
  for (let i = 0; i < groups.length; i += GROUPS_PER_BATCH) {
    const batch = groups.slice(i, i + GROUPS_PER_BATCH).flat();
    batches.push([batch[0].chunkIndex, batch[batch.length - 1].chunkIndex]);
  }
  return batches;
}

// Add the entities of one batch of chunks to the graph
export async function extractDocumentEntities(
  docId: string,
  userId: string,
  [first, last]: ChunkRange,
): Promise<void> {
  await getDocument(docId, userId);
  const chunks = await getDocumentChunkTexts(docId, userId, first, last);
  // A batch starts where a group starts, so this gives the same groups again
  await trackUsage(userId, "documents", () =>
    processEntityGroups(groupChunks(chunks), userId),
  );
}

// Link the document's entities to similar ones and mark it completed
export async function finishDocument(
  docId: string,
  userId: string,
  failedBatches: number,
): Promise<void> {
  await getDocument(docId, userId);
  await processCrossDocumentEntityResolution(
    docId,
    userId,
    await getDocumentEntities(docId, userId),
  );

  // After the last write, so a deletion that starts later removes everything
  await getDocument(docId, userId);
  await updateDocument(docId, userId, {
    processingStatus: "completed",
    graphIncomplete: failedBatches > 0,
  });
  logInfo("Document processing completed", { docId, failedBatches });
}

// Mark the document failed, or remove what was written if it was deleted
export async function failDocument(
  docId: string,
  userId: string,
  errorMessage: string,
): Promise<void> {
  try {
    await getDocument(docId, userId);
  } catch (error) {
    if (!(error instanceof DocumentDeletedError)) throw error;
    // The deletion may have run before the last vectors or graph nodes were
    // written, so remove them here too
    await deleteVectorsByDocId(docId, userId);
    await deleteDocumentGraph(docId, userId);
  }
  // Also when deleted: if the deletion failed, the document is still listed
  await updateDocument(docId, userId, {
    processingStatus: "failed",
    errorMessage,
  });
}

// Throws if the document was deleted, or is being deleted
async function getDocument(docId: string, userId: string) {
  const documents = await getDocumentsCollection();
  const document = await documents.findOne({ docId, userId });
  if (!document || document.deletingAt) throw new DocumentDeletedError();
  return document;
}

// Update the record, clearing the error of an earlier run unless there is one
async function updateDocument(
  docId: string,
  userId: string,
  fields: Partial<Document>,
): Promise<void> {
  const documents = await getDocumentsCollection();
  await documents.updateOne(
    { docId, userId },
    {
      $set: { ...fields, updatedAt: new Date() },
      ...(!fields.errorMessage && { $unset: { errorMessage: 1 } }),
    },
  );
}
