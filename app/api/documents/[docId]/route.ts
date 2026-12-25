import { type NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getDocumentsCollection } from "@/lib/db/mongodb";
import { logError } from "@/lib/log";

// GET /api/documents/[docId] - Get specific document details
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ docId: string }> },
) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const { docId } = await params;

    const documentsCollection = await getDocumentsCollection();
    const document = await documentsCollection.findOne({ docId, userId });

    if (!document) {
      return NextResponse.json(
        { success: false, error: "Document not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({
      success: true,
      document,
    });
  } catch (error) {
    logError("Error fetching document", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch document" },
      { status: 500 },
    );
  }
}

// PATCH /api/documents/[docId] - Update document metadata
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ docId: string }> },
) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const { docId } = await params;
    const updates = await request.json();

    // `filename` is deliberately not editable: it's part of the storage key
    // (`${userId}/${docId}/${filename}`) that download and delete rebuild, so
    // renaming it would orphan the stored file. `originalName` is the
    // user-facing name returned on download and is safe to change.
    const updateData: Record<string, unknown> = {};

    if (updates?.originalName !== undefined) {
      if (
        typeof updates.originalName !== "string" ||
        !updates.originalName.trim()
      ) {
        return NextResponse.json(
          { success: false, error: "originalName must be a non-empty string" },
          { status: 400 },
        );
      }
      updateData.originalName = updates.originalName.trim();
    }

    if (updates?.metadata !== undefined) {
      if (
        typeof updates.metadata !== "object" ||
        updates.metadata === null ||
        Array.isArray(updates.metadata)
      ) {
        return NextResponse.json(
          { success: false, error: "metadata must be an object" },
          { status: 400 },
        );
      }
      updateData.metadata = updates.metadata;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { success: false, error: "No valid updates provided" },
        { status: 400 },
      );
    }

    const documentsCollection = await getDocumentsCollection();
    const result = await documentsCollection.updateOne(
      { docId, userId },
      {
        $set: {
          ...updateData,
          updatedAt: new Date(),
        },
      },
    );

    if (result.matchedCount === 0) {
      return NextResponse.json(
        { success: false, error: "Document not found" },
        { status: 404 },
      );
    }

    // Get updated document
    const updatedDocument = await documentsCollection.findOne({
      docId,
      userId,
    });

    return NextResponse.json({
      success: true,
      document: updatedDocument,
      message: "Document updated successfully",
    });
  } catch (error) {
    logError("Error updating document", error);
    return NextResponse.json(
      { success: false, error: "Failed to update document" },
      { status: 500 },
    );
  }
}
