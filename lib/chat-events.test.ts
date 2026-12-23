import assert from "node:assert/strict";
import { test } from "node:test";
import { type ChatEvent, readChatEvents } from "./chat-events";

test("events survive being split anywhere, even inside a character", async () => {
  const sent: ChatEvent[] = [
    { type: "search", query: "café in Calder Bridge" },
    { type: "draft", text: "It cost €14 million.\nIn total." },
    { type: "error" },
  ];
  const bytes = new TextEncoder().encode(
    sent.map((event) => `${JSON.stringify(event)}\n`).join(""),
  );
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  const received: ChatEvent[] = [];
  for await (const event of readChatEvents(body)) received.push(event);
  assert.deepEqual(received, sent);
});
