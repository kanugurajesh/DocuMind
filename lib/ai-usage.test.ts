import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";
import { costOf } from "./ai/prices";
import { recordChatUsage, recordEmbeddingUsage } from "./ai/usage";

// The real AI client against a stand-in provider, and a stand-in for MongoDB

interface Update {
  $inc: { calls: number; inputTokens: number; outputTokens: number };
  $setOnInsert: { userId: string; task: string; model: string; day: string };
}

let saved: Update[];
let deleting: string | null;
let down: boolean;

mock.module("@/lib/db/mongodb", {
  namedExports: {
    getAccountDeletionsCollection: async () => ({
      findOne: async ({ _id }: { _id: string }) =>
        _id === deleting ? { _id } : null,
    }),
    getAiUsageCollection: async () => ({
      bulkWrite: async (writes: Array<{ updateOne: { update: Update } }>) => {
        if (down) throw new Error("MongoDB is down");
        saved.push(...writes.map(({ updateOne }) => updateOne.update));
      },
    }),
  },
});

const usage = { prompt_tokens: 100, completion_tokens: 20, total_tokens: 150 };
const server = createServer(async (request, response) => {
  let text = "";
  for await (const piece of request) text += piece;
  const body = JSON.parse(text);
  if (request.url?.endsWith("/embeddings")) {
    response.setHeader("Content-Type", "application/json");
    const data = body.input.map(() => ({ embedding: [1, 0, 0] }));
    response.end(JSON.stringify({ data })); // like Gemini, without usage
  } else if (body.stream) {
    response.setHeader("Content-Type", "text/event-stream");
    const chunks = [
      { choices: [{ index: 0, delta: { content: "Hi" } }] },
      { choices: [], usage },
    ];
    for (const chunk of chunks) {
      response.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }
    response.end("data: [DONE]\n\n");
  } else {
    response.setHeader("Content-Type", "application/json");
    const choices = [{ message: { role: "assistant", content: "Hi" } }];
    response.end(JSON.stringify({ choices, usage }));
  }
});

let trackUsage: typeof import("./ai-usage").trackUsage;
let completeChat: typeof import("./ai/complete").completeChat;
let generateEmbeddings: typeof import("./ai/embeddings").generateEmbeddings;

before(async () => {
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  Object.assign(process.env, {
    CHAT_PROVIDER: "ollama",
    EMBEDDING_PROVIDER: "ollama",
    OLLAMA_BASE_URL: `http://127.0.0.1:${port}/v1`,
    OLLAMA_EMBEDDING_MODEL: "embedder",
    EMBEDDING_DIMENSIONS: "3",
  });
  ({ trackUsage } = await import("./ai-usage"));
  ({ completeChat } = await import("./ai/complete"));
  ({ generateEmbeddings } = await import("./ai/embeddings"));
});

after(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  saved = [];
  deleting = null;
  down = false;
});

const ask = (onDraft?: () => void) =>
  completeChat(
    { model: "chatter", messages: [{ role: "user", content: "Hi" }] },
    onDraft,
  );

test("the tokens of every call are added up per model", async () => {
  await trackUsage("user-1", "chat", async () => {
    await generateEmbeddings(["four", "12345678"]);
    await ask();
    await ask(() => {}); // streamed
  });

  const [embedding, chat] = saved;
  assert.equal(saved.length, 2);
  assert.deepEqual(embedding.$inc, {
    calls: 1,
    inputTokens: 3, // estimated from 12 characters
    outputTokens: 0,
  });
  // 30 tokens of reasoning are only in the total
  assert.deepEqual(chat.$inc, {
    calls: 2,
    inputTokens: 200,
    outputTokens: 100,
  });
  const { userId, task, model, day } = chat.$setOnInsert;
  assert.deepEqual([userId, task, model], ["user-1", "chat", "chatter"]);
  assert.match(day, /^\d{4}-\d\d-\d\d$/);
});

test("requests at the same moment are counted for their own user", async () => {
  await Promise.all([
    trackUsage("user-1", "chat", () => ask()),
    trackUsage("user-2", "chat", () => Promise.all([ask(), ask(), ask()])),
  ]);
  const calls = Object.fromEntries(
    saved.map(({ $inc, $setOnInsert }) => [$setOnInsert.userId, $inc.calls]),
  );
  assert.deepEqual(calls, { "user-1": 1, "user-2": 3 });
});

test("failed work still counts what it used, and still fails", async () => {
  const work = trackUsage("user-1", "documents", async () => {
    await ask();
    throw new Error("Failed later");
  });
  await assert.rejects(work, /Failed later/);
  assert.equal(saved.length, 1);
});

test("an answer isn't lost when its usage can't be saved", async (context) => {
  const logged = context.mock.method(console, "error", () => {});
  down = true;
  const { message } = await trackUsage("user-1", "chat", () => ask());
  assert.equal(message?.content, "Hi");
  assert.equal(logged.mock.callCount(), 1);
});

test("nothing is saved for a deleted account, or without any calls", async () => {
  deleting = "user-1";
  await trackUsage("user-1", "chat", () => ask());
  await trackUsage("user-2", "chat", async () => {});
  assert.deepEqual(saved, []);
});

test("calls outside a tracked request, as in the evals, are ignored", async () => {
  await ask();
  recordChatUsage("chatter", usage);
  recordEmbeddingUsage("embedder", ["text"]);
  assert.deepEqual(saved, []);
});

test("costs use the price per million tokens", () => {
  const tokens = { calls: 1, inputTokens: 1_000_000, outputTokens: 100_000 };
  assert.equal(costOf("gemini-3.5-flash-lite", tokens)?.toFixed(4), "0.5500");
  assert.equal(costOf("qwen2.5:3b", tokens), null);
});
