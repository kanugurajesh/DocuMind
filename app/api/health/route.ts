import { NextResponse } from "next/server";
import { checkDatabaseHealth } from "@/lib/db/init";

export const dynamic = "force-dynamic";

const REUSE_MS = 10 * 1000;
let last: { at: number; healthy: Promise<boolean> } | undefined;

// GET /api/health - Whether the app can reach its databases, for uptime
// monitors. Anyone can call it, so it says no more than that (the reason is in
// the logs), and many calls at once cause a single check.
export async function GET() {
  if (!last || Date.now() - last.at > REUSE_MS) {
    last = { at: Date.now(), healthy: checkDatabaseHealth() };
  }
  const healthy = await last.healthy;
  return NextResponse.json(
    { status: healthy ? "ok" : "error" },
    {
      status: healthy ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
