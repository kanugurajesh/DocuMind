import { auth } from "@/lib/auth";
import { type NextRequest, NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { start } from "workflow/api";
import { isAccountBeingDeleted } from "@/lib/account";
import { getDocumentsCollection } from "@/lib/db/mongodb";
import { getQuotaError, limitRequests } from "@/lib/limits";
import { deleteFile, uploadFileBuffer } from "@/lib/storage/s3";
import type { Document } from "@/types";
import { processDocument } from "@/workflows/process-document";

export async function POST(request: NextRequest) {
  try {
    // Authenticate user
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    // Before the file is read, since that is part of the cost
    const limited = await limitRequests("upload", userId);
    if (limited) return limited;

    // Parse form data
    const formData = await request.formData();
    const file = formData.get("file") as File;

    if (!file) {
      return NextResponse.json(
        { success: false, error: "No file provided" },
        { status: 400 },
      );
    }

    // Validate file type
    const allowedTypes = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/plain",
    ];

    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Unsupported file type. Please upload PDF, DOCX, or TXT files. (Legacy .doc files must be saved as .docx first.)",
        },
        { status: 400 },
      );
    }

    // Validate file size (default 4.5MB, the most Vercel accepts)
    const maxSizeMB = Number(process.env.MAX_FILE_SIZE_MB) || 4.5;
    const maxSizeBytes = maxSizeMB * 1024 * 1024;

    if (file.size > maxSizeBytes) {
      return NextResponse.json(
        {
          success: false,
          error: `File size exceeds ${maxSizeMB}MB limit`,
        },
        { status: 400 },
      );
    }

    const quotaError = await getQuotaError(userId, file.size);
    if (quotaError) {
      return NextResponse.json(
        { success: false, error: quotaError },
        { status: 403 },
      );
    }

    // Generate unique document ID
    const docId = uuidv4();
    const fileBuffer = Buffer.from(await file.arrayBuffer());

    // `filename` becomes the last segment of the storage key
    // (`${userId}/${docId}/${filename}`), so path separators and control
    // characters must not survive into it. `originalName` keeps the name as
    // uploaded for display and downloads.
    const filename =
      // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control chars is the point
      file.name.replace(/[\\/\x00-\x1F\x7F]/g, "_").trim() || "document";

    // Upload to AWS S3
    const { blobUrl } = await uploadFileBuffer(
      filename,
      fileBuffer,
      file.type,
      userId,
      docId,
    );

    // Create document record in MongoDB
    const document: Omit<Document, "_id"> = {
      docId,
      filename,
      originalName: file.name,
      blobUrl,
      userId,
      uploadedAt: new Date(),
      fileSize: file.size,
      fileType: file.type,
      processingStatus: "pending",
      metadata: {
        // Will be populated during processing
      },
    };

    const documentsCollection = await getDocumentsCollection();
    await documentsCollection.insertOne(document);

    const discard = async () => {
      await deleteFile(`${userId}/${docId}/${filename}`);
      await documentsCollection.deleteOne({ docId, userId });
    };

    // Checked after the insert: a deletion that starts later finds the record
    // and removes it, and one that started earlier is seen here
    if (await isAccountBeingDeleted(userId)) {
      await discard();
      return NextResponse.json(
        { success: false, error: "This account is being deleted" },
        { status: 403 },
      );
    }

    // Runs in the background and carries on after a restart. The token allows
    // only one run per document at a time.
    try {
      await start(processDocument, [docId, userId], {
        hook: { token: `document:${docId}` },
      });
    } catch (error) {
      await discard(); // or it would stay "pending" for good
      throw error;
    }

    return NextResponse.json({
      success: true,
      docId,
      filename,
      message: "File uploaded successfully. Processing will begin shortly.",
    });
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Internal server error during upload",
      },
      { status: 500 },
    );
  }
}

// Handle OPTIONS request for CORS
export async function OPTIONS(_request: NextRequest) {
  return new NextResponse(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
}
