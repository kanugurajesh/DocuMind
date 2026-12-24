import { auth } from "@/lib/auth";
import { type NextRequest, NextResponse } from "next/server";
import { processEntityClustering } from "@/lib/ai/entities";
import { limitRequests } from "@/lib/limits";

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
    console.error("Entity clustering error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 },
    );
  }
}
