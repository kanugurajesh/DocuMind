import type { ChatResponse } from "@/types";

export const MAX_QUESTION_LENGTH = 2000;

// What /api/chat streams back, one JSON object per line. It always ends with
// "done" or "error".
export type ChatEvent =
  | { type: "search"; query: string } // a follow-up search has started
  | { type: "draft"; text: string } // the answer so far, replacing the last one
  | { type: "done"; response: ChatResponse }
  | { type: "error" };

export async function* readChatEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = done ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      if (line) yield JSON.parse(line);
    }
    if (done) return;
  }
}
