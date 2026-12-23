// Shared by the eval scripts: response cache, rate-limit handling and the
// in-memory search index.

import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  cosineSimilarity,
  generateEmbeddings,
  generateQueryEmbedding,
} from "../lib/ai/embeddings";
import { chunkText } from "../lib/ai/processing";
import { CACHE_DIR, type EvalDocument } from "./dataset";
import type { RankedChunk } from "./metrics";

const MIN_SCORE = 0.2; // same threshold as lib/ai/chat.ts
export const MAX_K = 10;

// JSONL cache: reruns are quick, and a run stopped by a daily quota resumes
export class Cache<T> {
  private entries = new Map<string, T>();
  private file: string;

  constructor(name: string, fresh = false) {
    this.file = path.join(CACHE_DIR, `${name.replace(/[^\w.-]/g, "_")}.jsonl`);
    if (existsSync(this.file) && !fresh) {
      for (const line of readFileSync(this.file, "utf8").split("\n")) {
        if (!line) continue;
        const { key, value } = JSON.parse(line);
        this.entries.set(key, value);
      }
    }
  }

  static key(...parts: unknown[]): string {
    return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  }

  get(key: string): T | undefined {
    return this.entries.get(key);
  }

  set(key: string, value: T) {
    this.entries.set(key, value);
    mkdirSync(CACHE_DIR, { recursive: true });
    appendFileSync(this.file, `${JSON.stringify({ key, value })}\n`);
  }
}

// Free tiers limit tokens per minute, which outlasts the SDK's own short
// backoff. Wait out the minute, but give up if the quota doesn't come back.
export async function waitOutRateLimit<T>(
  request: () => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (error) {
      const cause = (error as Error).cause ?? error;
      if ((cause as { status?: number }).status !== 429 || attempt === 4) {
        throw error;
      }
      console.log(`Rate limited, waiting 60s (attempt ${attempt} of 3)`);
      await new Promise((resolve) => setTimeout(resolve, 60_000));
    }
  }
}

export interface IndexedChunk extends RankedChunk {
  filename: string;
  vector: number[];
}

export function embeddingCacheKey(task: string, text: string): string {
  return Cache.key(
    task,
    text,
    process.env.EMBEDDING_TASK_PREFIXES === "true",
    process.env.EMBEDDING_DIMENSIONS,
  );
}

export async function buildIndex(
  documents: EvalDocument[],
  chunkSize: number,
  overlap: number,
  cache: Cache<number[]>,
): Promise<IndexedChunk[]> {
  const chunks = documents.flatMap((doc) =>
    chunkText(doc.text, chunkSize, overlap).map((chunk) => ({
      docId: doc.docId,
      filename: doc.filename,
      text: chunk.text,
      startPosition: chunk.startPosition,
      endPosition: chunk.endPosition,
      key: embeddingCacheKey("document", chunk.text),
    })),
  );

  const missing = chunks.filter((chunk) => !cache.get(chunk.key));
  const batchSize = 20; // small enough for a free tier's tokens per minute
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize);
    const vectors = await waitOutRateLimit(() =>
      generateEmbeddings(batch.map((c) => c.text)),
    );
    batch.forEach((chunk, j) => {
      cache.set(chunk.key, vectors[j]);
    });
  }

  return chunks.map(({ key, ...chunk }) => ({
    ...chunk,
    vector: cache.get(key) as number[],
  }));
}

export async function search(
  question: string,
  index: IndexedChunk[],
  cache: Cache<number[]>,
  k = MAX_K,
): Promise<IndexedChunk[]> {
  const key = embeddingCacheKey("query", question);
  let query = cache.get(key);
  if (!query) {
    query = await waitOutRateLimit(() => generateQueryEmbedding(question));
    cache.set(key, query);
  }
  const vector = query;
  return index
    .map((chunk) => ({ chunk, score: cosineSimilarity(vector, chunk.vector) }))
    .filter(({ score }) => score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ chunk }) => chunk);
}

export const round = (value: number) => Math.round(value * 1000) / 1000;

export function save(name: string, data: unknown) {
  const dir = path.join(process.cwd(), "eval", "results");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name.replace(/[^\w.-]/g, "_")}.json`);
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`Saved ${path.relative(process.cwd(), file)}`);
}

export async function mapConcurrent<T, R>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await run(items[i]);
      }
    }),
  );
  return results;
}
