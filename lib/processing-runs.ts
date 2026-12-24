import { getHookByToken, start } from "workflow/api";
import { HookNotFoundError } from "workflow/errors";
import { processDocument } from "@/workflows/process-document";
import { getDocumentsCollection } from "./db/mongodb";

const CHECK_INTERVAL_MS = 60 * 1000;

export const STOPPED_MESSAGE = "Processing stopped before it finished.";

// Held by a document's run until it ends, so no other run can start meanwhile
const tokenFor = (docId: string) => `document:${docId}`;

// Process a document in the background, carrying on after a restart. Throws
// HookConflictError if it is being processed already.
export async function startProcessing(
  docId: string,
  userId: string,
): Promise<void> {
  await start(processDocument, [docId, userId], {
    hook: { token: tokenFor(docId) },
  });
}

// Mark a user's documents failed if they look unfinished but have no run, for
// example because the run was cancelled or its history was lost. Each document
// is checked at most once a minute, since the dashboard asks every 3 seconds.
export async function failStoppedDocuments(userId: string): Promise<void> {
  const documents = await getDocumentsCollection();
  const cutoff = new Date(Date.now() - CHECK_INTERVAL_MS);
  const unfinished = {
    userId,
    processingStatus: { $in: ["pending", "processing"] },
    deletingAt: { $exists: false },
    // A new document has no run for a moment. `$not` also matches records
    // without the field.
    uploadedAt: { $not: { $gt: cutoff } },
    updatedAt: { $not: { $gt: cutoff } },
  };
  const toCheck = await documents
    .find({ ...unfinished, runCheckedAt: { $not: { $gt: cutoff } } })
    .project<{ docId: string }>({ docId: 1 })
    .toArray();

  await Promise.all(
    toCheck.map(async ({ docId }) => {
      const now = new Date();
      if (await hasRun(docId)) {
        await documents.updateOne(
          { docId, userId },
          { $set: { runCheckedAt: now } },
        );
        return;
      }
      // The run may have finished since the query, so match the status again
      await documents.updateOne(
        { ...unfinished, docId },
        {
          $set: {
            processingStatus: "failed",
            errorMessage: STOPPED_MESSAGE,
            updatedAt: now,
          },
        },
      );
    }),
  );
}

async function hasRun(docId: string): Promise<boolean> {
  try {
    await getHookByToken(tokenFor(docId));
    return true;
  } catch (error) {
    if (HookNotFoundError.is(error)) return false;
    throw error;
  }
}
