import { type NextRequest, NextResponse } from "next/server";
import { processTopicModeling } from "@/lib/ai/topic-modeling";
import { trackUsage } from "@/lib/ai-usage";
import { auth } from "@/lib/auth";
import { limitRequests } from "@/lib/limits";
import { logError } from "@/lib/log";

// POST /api/graph/topics - Trigger topic modeling for user documents
export async function POST(_request: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const limited = await limitRequests("graphTopics", userId);
    if (limited) return limited;

    // Trigger topic modeling process
    await trackUsage(userId, "topics", () => processTopicModeling(userId));

    return NextResponse.json({
      success: true,
      message: "Topic modeling completed successfully",
    });
  } catch (error) {
    logError("Topic modeling error", error);
    return NextResponse.json(
      {
        success: false,
        error: "Failed to extract topics. Please try again.",
      },
      { status: 500 },
    );
  }
}
