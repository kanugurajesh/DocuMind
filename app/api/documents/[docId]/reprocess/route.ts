import { type NextRequest, NextResponse } from "next/server";
import { HookConflictError } from "workflow/errors";
import { auth } from "@/lib/auth";
import { getDocumentsCollection } from "@/lib/db/mongodb";
import { limitRequests } from "@/lib/limits";
import { logError } from "@/lib/log";
import { startProcessing } from "@/lib/processing-runs";

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ success: false, error }, { status });

// POST /api/documents/[docId]/reprocess - Process a document again after it
// failed or its graph was left incomplete
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ docId: string }> },
) {
  try {
    const { userId } = await auth();
    if (!userId) return errorResponse("Unauthorized", 401);

    const limited = await limitRequests("reprocess", userId);
    if (limited) return limited;

    const { docId } = await params;
    const documents = await getDocumentsCollection();

    // Only one of several clicks at once gets the document
    const before = await documents.findOneAndUpdate(
      {
        docId,
        userId,
        deletingAt: { $exists: false },
        $or: [
          { processingStatus: "failed" },
          { processingStatus: "completed", graphIncomplete: true },
        ],
      },
      {
        $set: { processingStatus: "pending", updatedAt: new Date() },
        $unset: { errorMessage: 1, graphIncomplete: 1 },
      },
      { returnDocument: "before" },
    );
    if (!before) {
      return (await documents.findOne({ docId, userId }))
        ? errorResponse("This document doesn't need processing again", 409)
        : errorResponse("Document not found", 404);
    }

    try {
      await startProcessing(docId, userId);
    } catch (error) {
      // Put it back as it was, so it can be tried again
      const { processingStatus, errorMessage, graphIncomplete } = before;
      await documents.updateOne(
        { docId, userId, processingStatus: "pending" },
        {
          $set: {
            processingStatus,
            ...(errorMessage && { errorMessage }),
            ...(graphIncomplete && { graphIncomplete }),
            updatedAt: new Date(),
          },
        },
      );
      // The run that failed is still ending
      if (HookConflictError.is(error)) {
        return errorResponse("Please try again in a few seconds", 409);
      }
      throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError("Error reprocessing document", error);
    return errorResponse("Failed to process the document again", 500);
  }
}
