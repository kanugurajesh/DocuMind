import { type NextRequest, NextResponse } from "next/server";
import { processDocumentSimilarity } from "@/lib/ai/document-similarity";
import { auth } from "@/lib/auth";
import { limitRequests } from "@/lib/limits";
import { logError } from "@/lib/log";

// POST /api/graph/similarity - Trigger document similarity analysis
export async function POST(_request: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const limited = await limitRequests("graphSimilarity", userId);
    if (limited) return limited;

    // Trigger document similarity analysis
    await processDocumentSimilarity(userId);

    return NextResponse.json({
      success: true,
      message: "Document similarity analysis completed successfully",
    });
  } catch (error) {
    logError("Document similarity analysis error", error);
    return NextResponse.json(
      {
        success: false,
        error: "Failed to compare documents. Please try again.",
      },
      { status: 500 },
    );
  }
}
