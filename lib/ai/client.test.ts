import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  chatOptions,
  getChatClient,
  getChatModel,
  getChatProvider,
  getEmbeddingModel,
  getEmbeddingProvider,
} from "./client";

const KEYS = [
  "AI_MODE",
  "CHAT_PROVIDER",
  "EMBEDDING_PROVIDER",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "GEMINI_EMBEDDING_MODEL",
  "GEMINI_REASONING_EFFORT",
];

beforeEach(() => {
  for (const key of KEYS) delete process.env[key];
});

test("both providers follow AI_MODE when not overridden", () => {
  assert.equal(getChatProvider(), "gemini");
  assert.equal(getEmbeddingProvider(), "gemini");
  process.env.AI_MODE = "local";
  assert.equal(getChatProvider(), "ollama");
  assert.equal(getEmbeddingProvider(), "ollama");
});

test("chat and embeddings can use different providers", () => {
  process.env.AI_MODE = "local";
  process.env.CHAT_PROVIDER = "Gemini";
  assert.equal(getChatProvider(), "gemini");
  assert.equal(getChatModel(), "gemini-3.5-flash-lite");
  assert.equal(getEmbeddingProvider(), "ollama");
  process.env.EMBEDDING_PROVIDER = "gemini";
  assert.equal(getEmbeddingModel(), "gemini-embedding-001");
});

test("an unknown provider falls back to AI_MODE", () => {
  process.env.EMBEDDING_PROVIDER = "unknown";
  assert.equal(getEmbeddingProvider(), "gemini");
});

test("a missing key fails with the variable name", () => {
  process.env.CHAT_PROVIDER = "gemini";
  assert.throws(() => getChatClient(), /GEMINI_API_KEY/);
});

test("chat options match what each provider accepts", () => {
  process.env.CHAT_PROVIDER = "ollama";
  assert.deepEqual(chatOptions(1000, 0.3), {
    temperature: 0.3,
    max_tokens: 1000,
  });
  process.env.CHAT_PROVIDER = "gemini";
  assert.deepEqual(chatOptions(1000, 0.3), {
    max_completion_tokens: 2024,
    reasoning_effort: "low",
  });
  process.env.GEMINI_REASONING_EFFORT = "medium";
  assert.deepEqual(chatOptions(1000, 0.3), {
    max_completion_tokens: 5096,
    reasoning_effort: "medium",
  });
});
