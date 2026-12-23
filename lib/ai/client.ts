import { OpenAI } from "openai";

// Chat and embeddings are configured independently, so e.g. Gemini chat can run
// on local Ollama embeddings. Every provider speaks the OpenAI /v1 API, so one
// SDK covers all of them and call sites never branch on the provider.

export type Provider = "gemini" | "openai" | "ollama";

const GEMINI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/";
const OLLAMA_DEFAULT_URL = "http://localhost:11434/v1";

const clients = new Map<string, OpenAI>();

function getAiMode(): "local" | "cloud" {
  return process.env.AI_MODE === "local" ? "local" : "cloud";
}

// CHAT_PROVIDER and EMBEDDING_PROVIDER override the backend per task; when
// unset, both follow AI_MODE so existing local/cloud setups keep working.
function resolveProvider(override: string | undefined): Provider {
  const provider = override?.toLowerCase();
  if (provider === "gemini" || provider === "openai" || provider === "ollama") {
    return provider;
  }
  return getAiMode() === "local" ? "ollama" : "openai";
}

export function getChatProvider(): Provider {
  return resolveProvider(process.env.CHAT_PROVIDER);
}

export function getEmbeddingProvider(): Provider {
  return resolveProvider(process.env.EMBEDDING_PROVIDER);
}

function requireEnv(name: string, purpose: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} environment variable is not set (required for ${purpose})`,
    );
  }
  return value;
}

function getClient(provider: Provider): OpenAI {
  const cached = clients.get(provider);
  if (cached) return cached;

  let client: OpenAI;
  switch (provider) {
    case "gemini":
      client = new OpenAI({
        baseURL: process.env.GEMINI_BASE_URL ?? GEMINI_BASE_URL,
        apiKey: requireEnv("GEMINI_API_KEY", "Gemini chat or embeddings"),
        maxRetries: 5, // free tier is rate-limited per minute
      });
      break;
    case "ollama":
      client = new OpenAI({
        baseURL: process.env.OLLAMA_BASE_URL ?? OLLAMA_DEFAULT_URL,
        apiKey: "ollama", // required by the SDK but ignored by Ollama
      });
      break;
    case "openai":
      client = new OpenAI({
        apiKey: requireEnv("OPENAI_API_KEY", "OpenAI chat or embeddings"),
      });
      break;
  }
  clients.set(provider, client);
  return client;
}

export function getChatClient(): OpenAI {
  return getClient(getChatProvider());
}

export function getEmbeddingClient(): OpenAI {
  return getClient(getEmbeddingProvider());
}

// Chat/completion model name for the active chat provider
export function getChatModel(): string {
  switch (getChatProvider()) {
    case "gemini":
      return process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
    case "ollama":
      return process.env.OLLAMA_CHAT_MODEL ?? "qwen2.5:3b";
    case "openai":
      return process.env.OPENAI_MODEL ?? "gpt-4o-mini";
  }
}

// Embedding model name for the active embedding provider
export function getEmbeddingModel(): string {
  switch (getEmbeddingProvider()) {
    case "gemini":
      // Not gemini-embedding-2: it can merge a list of inputs into one vector,
      // which would break the batched calls in embeddings.ts
      return process.env.GEMINI_EMBEDDING_MODEL ?? "gemini-embedding-001";
    case "ollama":
      return process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text";
    case "openai":
      return process.env.OPENAI_EMBEDDING_MODEL ?? "text-embedding-3-small";
  }
}

type ReasoningEffort = "low" | "medium" | "high";

type ChatOptions =
  | { temperature: number; max_tokens: number }
  | {
      max_completion_tokens: number;
      reasoning_effort: ReasoningEffort;
    };

function getReasoningEffort(value: string | undefined): ReasoningEffort {
  return value === "medium" || value === "high" ? value : "low";
}

// Sampling and output-length parameters for a chat completion. Gemini models
// reason before answering and those hidden tokens count against the completion
// budget, so it gets headroom on top of the visible answer length, and effort
// is kept low by default for latency. They also deprecate temperature.
export function chatOptions(
  maxOutputTokens: number,
  temperature: number,
): ChatOptions {
  if (getChatProvider() !== "gemini") {
    return { temperature, max_tokens: maxOutputTokens };
  }
  const effort = getReasoningEffort(process.env.GEMINI_REASONING_EFFORT);
  const headroom = { low: 1024, medium: 4096, high: 8192 }[effort];
  return {
    max_completion_tokens: maxOutputTokens + headroom,
    reasoning_effort: effort,
  };
}
