import { NextResponse } from "next/server";
import { deleteAccount } from "@/lib/account";
import { auth } from "@/lib/auth";
import { logError } from "@/lib/log";

// DELETE /api/account - Delete the signed-in user's account and all their data
export async function DELETE() {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    await deleteAccount(userId);
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("Error deleting account", error);
    return NextResponse.json(
      {
        success: false,
        error:
          "Your account could not be completely deleted. Please try again.",
      },
      { status: 500 },
    );
  }
}
