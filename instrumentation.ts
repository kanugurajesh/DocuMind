// Runs once when the server starts
export async function register() {
  // The import must stay inside this block, or it ends up in the Edge build
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Continue the documents that were being processed when the server stopped.
    // Vercel does this by itself; the local runtime only does it when started.
    const { getWorld } = await import("workflow/runtime");
    await (await getWorld()).start?.();
  }
}
