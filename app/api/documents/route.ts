import { type NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getDocumentsCollection } from "@/lib/db/mongodb";
import { deleteDocumentGraph } from "@/lib/db/neo4j";
import { deleteVectorsByDocId } from "@/lib/db/vectors";
import { logError } from "@/lib/log";
import { failStoppedDocuments } from "@/lib/processing-runs";
import { deleteFile } from "@/lib/storage/s3";

// GET /api/documents - List user's documents
export async function GET(request: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const { searchParams } = new URL(request.url);
    // Clamp so `limit=0` can't divide by zero below and negative/NaN values
    // can't reach Mongo's skip()/limit() (which reject them).
    const parsedPage = Number.parseInt(searchParams.get("page") || "1", 10);
    const parsedLimit = Number.parseInt(searchParams.get("limit") || "10", 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(parsedLimit, 100)
        : 10;
    const skip = (page - 1) * limit;

    // The list is still worth showing if this check fails
    await failStoppedDocuments(userId).catch((error) =>
      logError("Error checking for stopped documents", error),
    );

    const documentsCollection = await getDocumentsCollection();

    // Get documents with pagination
    const documents = await documentsCollection
      .find({ userId })
      .sort({ uploadedAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();

    // Get total count for pagination
    const total = await documentsCollection.countDocuments({ userId });

    return NextResponse.json({
      success: true,
      documents,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1,
      },
    });
  } catch (error) {
    logError("Error fetching documents", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch documents" },
      { status: 500 },
    );
  }
}

// DELETE /api/documents - Delete a document
export async function DELETE(request: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const { searchParams } = new URL(request.url);
    const docId = searchParams.get("docId");

    if (!docId) {
      return NextResponse.json(
        { success: false, error: "Document ID required" },
        { status: 400 },
      );
    }

    const documentsCollection = await getDocumentsCollection();

    // Find the document to ensure it belongs to the user
    const document = await documentsCollection.findOne({ docId, userId });

    if (!document) {
      return NextResponse.json(
        { success: false, error: "Document not found or access denied" },
        { status: 404 },
      );
    }

    try {
      // Tells processDocument to stop and clean up if it is still running
      await documentsCollection.updateOne(
        { docId, userId },
        { $set: { deletingAt: new Date() } },
      );

      // Vectors first: they are what search and chat read
      await deleteVectorsByDocId(docId, userId);

      // Delete the stored file and graph in parallel
      await Promise.all([
        deleteFile(`${userId}/${docId}/${document.filename}`),
        deleteDocumentGraph(docId, userId),
      ]);

      // Remove the MongoDB record last: if a step above fails, the document
      // stays listed so the user can retry, instead of the file and graph
      // being orphaned with no record pointing at them
      await documentsCollection.deleteOne({ docId, userId });

      return NextResponse.json({
        success: true,
        message: "Document deleted successfully",
      });
    } catch (deleteError) {
      logError("Error during document deletion", deleteError);

      return NextResponse.json(
        {
          success: false,
          error: "Failed to completely delete document. Please try again.",
        },
        { status: 500 },
      );
    }
  } catch (error) {
    logError("Error in delete document", error);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
