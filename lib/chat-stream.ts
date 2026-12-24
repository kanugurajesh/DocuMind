import type { ChatRequest, ChatResponse } from "@/types";
import { type ChatEvent, readChatEvents } from "./chat-events";

export class SessionEndedError extends Error {}
// Its message is written for the user
export class RateLimitedError extends Error {}

// Ask a question, reporting progress until the answer is complete
export async function askDocuments(
  request: ChatRequest,
  signal: AbortSignal,
  onProgress: (event: Extract<ChatEvent, { type: "search" | "draft" }>) => void,
): Promise<ChatResponse> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  if (response.status === 401) throw new SessionEndedError();
  if (response.status === 429) {
    throw new RateLimitedError((await response.json()).error);
  }
  if (!response.ok || !response.body) {
    throw new Error(`Chat request failed (${response.status})`);
  }

  for await (const event of readChatEvents(response.body)) {
    if (event.type === "done") return event.response;
    if (event.type === "error") break;
    onProgress(event);
  }
  throw new Error("The answer failed or was cut off");
}
