import { type NextRequest, NextResponse } from "next/server";
import { processEntityClustering } from "@/lib/ai/entities";
import { auth } from "@/lib/auth";
import { limitRequests } from "@/lib/limits";
import { logError } from "@/lib/log";

// POST /api/graph/cluster - Trigger entity clustering for user
export async function POST(_request: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const limited = await limitRequests("graphCluster", userId);
    if (limited) return limited;

    // Trigger entity clustering process
    await processEntityClustering(userId);

    return NextResponse.json({
      success: true,
      message: "Entity clustering completed successfully",
    });
  } catch (error) {
    logError("Entity clustering error", error);
    return NextResponse.json(
      {
        success: false,
        error: "Failed to cluster entities. Please try again.",
      },
      { status: 500 },
    );
  }
}
