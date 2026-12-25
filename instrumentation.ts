import type { Instrumentation } from "next";
import { logError } from "@/lib/log";

// Errors no route caught, such as a page that failed to render
export const onRequestError: Instrumentation.onRequestError = (
  error,
  { method, path },
  { routePath, routeType },
) => {
  // Without the query string, which can hold what the user searched for
  const [pathname] = path.split("?");
  logError("Unhandled server error", error, {
    method,
    path: pathname,
    routePath,
    routeType,
  });
};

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
