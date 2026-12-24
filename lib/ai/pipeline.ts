import { v4 as uuidv4 } from "uuid";
import { getDocumentsCollection } from "../db/mongodb";
import {
  createChunkNodes,
  createDocumentNode,
  deleteDocumentGraph,
  ensureNeo4jConstraints,
} from "../db/neo4j";
import {
  deleteVectorsByDocId,
  initializeQdrantCollection,
  insertVectors,
} from "../db/qdrant";
import { generateEmbeddings } from "./embeddings";
import {
  processCrossDocumentEntityResolution,
  processDocumentEntities,
} from "./entities";
import {
  chunkText,
  DEFAULT_CHUNK_SIZE,
  extractTextFromFile,
  preprocessText,
} from "./processing";

export interface ProcessingResult {
  success: boolean;
  docId: string;
  chunksProcessed: number;
  entitiesExtracted: number;
  error?: string;
}

// Main document processing pipeline
export async function processDocument(
  docId: string,
  userId: string,
  filename: string,
  fileType: string,
): Promise<ProcessingResult> {
  console.log(`Starting processing for document: ${docId}`);

  try {
    // Update status to processing
    await updateDocumentStatus(docId, "processing");

    // Step 1: Extract text from the uploaded file
    console.log("Step 1: Extracting text...");
    const blobName = `${userId}/${docId}/${filename}`;
    const extractedContent = await extractTextFromFile(blobName, fileType);

    // Update document metadata
    await updateDocumentMetadata(docId, extractedContent.metadata);

    // Step 2: Preprocess and chunk the text
    console.log("Step 2: Chunking text...");
    const preprocessedText = preprocessText(extractedContent.text);
    const chunkSize = Number(process.env.MAX_CHUNK_SIZE) || DEFAULT_CHUNK_SIZE;
    const chunks = chunkText(preprocessedText, chunkSize, 50);

    if (chunks.length === 0) {
      throw new Error("No text chunks generated from document");
    }

    // Step 3: Generate embeddings for all chunks
    console.log(`Step 3: Generating embeddings for ${chunks.length} chunks...`);
    const chunkTexts = chunks.map((chunk) => chunk.text);
    const embeddings = await generateEmbeddings(chunkTexts);

    // Step 4: Prepare vector data for Qdrant
    console.log("Step 4: Preparing vector data...");
    const vectorData = chunks.map((chunk, index) => {
      // Generate a proper UUID for Qdrant point ID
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

    // Step 5: Store vectors in Qdrant
    await stopIfDeleted(docId, userId);
    console.log("Step 5: Storing vectors in Qdrant...");
    // Ensure Qdrant collection exists before inserting vectors
    await initializeQdrantCollection();
    await insertVectors(vectorData);

    // Step 6: Create graph nodes in Neo4j
    console.log("Step 6: Creating graph structure in Neo4j...");

    await ensureNeo4jConstraints();

    // Create document node
    await createDocumentNode(docId, userId, filename);

    // Create all chunk nodes and CONTAINS relationships in one query
    await createChunkNodes(
      docId,
      userId,
      chunks.map((chunk, i) => ({
        chunkId: vectorData[i].id, // Same UUID as the Qdrant point
        text: chunk.text,
        chunkIndex: chunk.chunkIndex,
      })),
    );

    // Step 7: Extract entities and populate knowledge graph
    await stopIfDeleted(docId, userId);
    console.log("Step 7: Extracting entities and relationships...");
    const chunkData = chunks.map((chunk, index) => ({
      id: vectorData[index].id, // Use the same UUID as the chunk node
      text: chunk.text,
    }));

    const extractedEntities = await processDocumentEntities(
      docId,
      userId,
      chunkData,
    );

    // Step 8: Process cross-document entity resolution
    console.log("Step 8: Processing cross-document entity resolution...");
    await processCrossDocumentEntityResolution(
      docId,
      userId,
      extractedEntities,
    );

    // After the last write, so a deletion that starts later removes everything
    await stopIfDeleted(docId, userId);

    // Step 9: Update document status to completed
    console.log("Step 9: Updating document status...");
    await updateDocumentStatus(docId, "completed");

    console.log(
      `Document processing completed for ${docId}: ${chunks.length} chunks, ${extractedEntities.length} entities`,
    );

    return {
      success: true,
      docId,
      chunksProcessed: chunks.length,
      entitiesExtracted: extractedEntities.length,
    };
  } catch (error) {
    console.error(`Error processing document ${docId}:`, error);

    // The deletion may have run before the last vectors or graph nodes were
    // written, so remove them here too
    try {
      if (await isDeleted(docId, userId)) {
        await deleteVectorsByDocId(docId, userId);
        await deleteDocumentGraph(docId, userId);
      }
    } catch (cleanupError) {
      console.error(`Error cleaning up document ${docId}:`, cleanupError);
    }

    // Update document status to failed
    await updateDocumentStatus(
      docId,
      "failed",
      error instanceof Error ? error.message : "Unknown error",
    );

    return {
      success: false,
      docId,
      chunksProcessed: 0,
      entitiesExtracted: 0,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

// Whether the document was deleted, or is being deleted
async function isDeleted(docId: string, userId: string): Promise<boolean> {
  const documentsCollection = await getDocumentsCollection();
  const document = await documentsCollection.findOne(
    { docId, userId },
    { projection: { deletingAt: 1 } },
  );
  return !document || Boolean(document.deletingAt);
}

async function stopIfDeleted(docId: string, userId: string): Promise<void> {
  if (await isDeleted(docId, userId)) {
    throw new Error("Processing stopped because the document was deleted");
  }
}

// Update document processing status
async function updateDocumentStatus(
  docId: string,
  status: "pending" | "processing" | "completed" | "failed",
  errorMessage?: string,
) {
  try {
    const documentsCollection = await getDocumentsCollection();
    const updateData: any = {
      processingStatus: status,
      updatedAt: new Date(),
    };

    if (errorMessage) {
      updateData.errorMessage = errorMessage;
    } else if (status === "completed") {
      // Clear any previous error message
      updateData.$unset = { errorMessage: 1 };
    }

    if (status === "completed" && updateData.$unset) {
      // Handle completed status with $unset separately
      const { $unset, ...setData } = updateData;
      await documentsCollection.updateOne({ docId }, { $set: setData, $unset });
    } else {
      await documentsCollection.updateOne({ docId }, { $set: updateData });
    }
  } catch (error) {
    console.error("Error updating document status:", error);
  }
}

// Update document metadata
async function updateDocumentMetadata(docId: string, metadata: any) {
  try {
    const documentsCollection = await getDocumentsCollection();
    await documentsCollection.updateOne(
      { docId },
      {
        $set: {
          metadata,
          updatedAt: new Date(),
        },
      },
    );
  } catch (error) {
    console.error("Error updating document metadata:", error);
  }
}

// Process document with background job (can be called from API)
export async function queueDocumentProcessing(
  docId: string,
  userId: string,
  filename: string,
  fileType: string,
) {
  // In a production environment, you would use a proper job queue like Bull or Agenda
  // For now, we'll process immediately in the background
  setImmediate(async () => {
    try {
      await processDocument(docId, userId, filename, fileType);
    } catch (error) {
      console.error("Background processing error:", error);
    }
  });
}

export default {
  processDocument,
  queueDocumentProcessing,
};
