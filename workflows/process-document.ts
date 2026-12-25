import {
  experimental_lock,
  FatalError,
  getStepMetadata,
  RetryableError,
} from "workflow";
import {
  type ChunkRange,
  DocumentDeletedError,
  extractDocumentEntities,
  failDocument,
  finishDocument,
  storeDocument,
  UnprocessableDocumentError,
} from "@/lib/ai/pipeline";
import { logError } from "@/lib/log";

// Each document waits for one of its user's slots, so a large upload can't hold
// up everyone else, and then for one of the slots all users share
const PER_USER = 2;
const ALL_USERS = 10;
// Longer than any document takes. A slot is given back when its run ends.
const LEASE = "1 day";

// Turn an uploaded file into searchable chunks and a graph. Finished steps are
// not repeated when the server restarts, and a failed step is tried again.
//
// Everything passed to or returned from a step is stored in the run's history,
// which deleting a document or an account doesn't clear. So pass IDs and counts
// only, never document text, entity names or file names.
export async function processDocument(docId: string, userId: string) {
  "use workflow";

  await using _user = await experimental_lock(`documents:${userId}`, {
    concurrency: PER_USER,
    lease: LEASE,
  });
  await using _all = await experimental_lock("documents", {
    concurrency: ALL_USERS,
    lease: LEASE,
  });

  try {
    const batches = await store(docId, userId);

    // Search works without the graph, so one bad batch doesn't fail the document
    let failedBatches = 0;
    for (const batch of batches) {
      try {
        await extract(docId, userId, batch);
      } catch {
        failedBatches++;
      }
    }

    await finish(docId, userId, failedBatches);
    return { success: true, failedBatches };
  } catch (error) {
    await fail(
      docId,
      userId,
      error instanceof Error ? error.message : "Unknown error",
    );
    return { success: false, failedBatches: 0 };
  }
}

async function store(docId: string, userId: string): Promise<ChunkRange[]> {
  "use step";
  return retrying(() => storeDocument(docId, userId));
}

async function extract(docId: string, userId: string, batch: ChunkRange) {
  "use step";
  await retrying(() => extractDocumentEntities(docId, userId, batch));
}

async function finish(docId: string, userId: string, failedBatches: number) {
  "use step";
  await retrying(() => finishDocument(docId, userId, failedBatches));
}

async function fail(docId: string, userId: string, message: string) {
  "use step";
  await retrying(() => failDocument(docId, userId, message));
}
// Without this step the document would look as if it were still processing
fail.maxRetries = 10;

// Wait longer after each failed attempt, and don't repeat what can't succeed
async function retrying<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (
      error instanceof DocumentDeletedError ||
      error instanceof UnprocessableDocumentError
    ) {
      throw new FatalError(message);
    }
    logError("Error in document processing step", error);
    const { attempt } = getStepMetadata();
    throw new RetryableError(message, { retryAfter: attempt ** 2 * 5000 });
  }
}
