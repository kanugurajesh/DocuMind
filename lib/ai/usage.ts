import { AsyncLocalStorage } from "node:async_hooks";

// Adds up the tokens used by the AI calls made inside `collectUsage`, however
// deep. Free of database imports, like the code that makes the calls. Outside
// of it, as in the evals, nothing is counted.

export interface TokenCount {
  calls: number;
  inputTokens: number;
  outputTokens: number;
}

export type UsageByModel = Map<string, TokenCount>;

const current = new AsyncLocalStorage<UsageByModel>();

// Run `work`, then hand over what it used, also if it failed
export async function collectUsage<T>(
  work: () => Promise<T>,
  save: (usage: UsageByModel) => Promise<void>,
): Promise<T> {
  const usage: UsageByModel = new Map();
  try {
    return await current.run(usage, work);
  } finally {
    if (usage.size > 0) await save(usage);
  }
}

export function recordUsage(
  model: string,
  inputTokens: number,
  outputTokens: number,
): void {
  const usage = current.getStore();
  if (!usage) return;
  const total = usage.get(model) ?? {
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
  total.calls += 1;
  total.inputTokens += inputTokens;
  total.outputTokens += outputTokens;
  usage.set(model, total);
}

export function recordChatUsage(
  model: string,
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens?: number;
  },
): void {
  const input = usage?.prompt_tokens ?? 0;
  // Reasoning is billed as output, but some providers only add it to the total
  const output = Math.max(
    usage?.completion_tokens ?? 0,
    (usage?.total_tokens ?? 0) - input,
  );
  recordUsage(model, input, output);
}

const CHARS_PER_TOKEN = 4;

// Gemini doesn't say how many tokens an embedding took, so estimate it from the
// length. That is about right for English and too low for, say, Chinese.
export function recordEmbeddingUsage(
  model: string,
  texts: string[],
  usage?: { prompt_tokens: number },
): void {
  const characters = texts.reduce((sum, text) => sum + text.length, 0);
  recordUsage(
    model,
    usage?.prompt_tokens || Math.ceil(characters / CHARS_PER_TOKEN),
    0,
  );
}
