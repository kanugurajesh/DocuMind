// RAG evaluation. Runs the app's own chunking, embedding and prompting code
// (lib/ai) over SQuAD 2.0 documents, so results describe DocuMind itself.
//
//   npm run eval -- retrieval --embed=ollama --chunk=500,250 --split=dev
//   npm run eval -- answers --chat=ollama --embed=ollama --top-k=5
//
// Search is exact cosine similarity in memory instead of Qdrant, so only an AI
// provider is needed. Qdrant also scans exactly at this collection size.

import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { buildAnswerPrompt, generateGroundedAnswer } from "../lib/ai/answer";
import { getChatModel, getEmbeddingModel } from "../lib/ai/client";
import {
  cosineSimilarity,
  generateEmbeddings,
  generateQueryEmbedding,
} from "../lib/ai/embeddings";
import { chunkText, DEFAULT_CHUNK_SIZE } from "../lib/ai/processing";
import {
  CACHE_DIR,
  type EvalDocument,
  type EvalQuestion,
  loadDataset,
  type Split,
} from "./dataset";
import {
  citedSources,
  containsAnswer,
  firstRelevantRank,
  isAbstention,
  isRelevant,
  mean,
  meanReciprocalRank,
  percentile,
  type RankedChunk,
  recallAt,
} from "./metrics";

const MIN_SCORE = 0.2; // same threshold as lib/ai/chat.ts
const MAX_K = 10;

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    embed: { type: "string", default: "ollama" },
    chat: { type: "string", default: "ollama" },
    chunk: { type: "string", default: String(DEFAULT_CHUNK_SIZE) },
    overlap: { type: "string", default: "50" },
    "top-k": { type: "string", default: "10" },
    prefixes: { type: "string" },
    split: { type: "string", default: "dev" },
    limit: { type: "string", default: "30" }, // answerable; a third as many unanswerable
    rpm: { type: "string", default: "0" },
    fresh: { type: "boolean", default: false },
  },
});

function oneOf<T extends string>(name: string, value: string, allowed: T[]): T {
  if (!allowed.includes(value as T)) {
    throw new Error(`--${name} must be one of: ${allowed.join(", ")}`);
  }
  return value as T;
}

function positiveInt(name: string, value: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    throw new Error(`--${name} must be a positive whole number`);
  }
  return number;
}

// JSONL cache: reruns are quick, and a run stopped by a daily quota resumes
class Cache<T> {
  private entries = new Map<string, T>();
  private file: string;

  constructor(name: string) {
    this.file = path.join(CACHE_DIR, `${name.replace(/[^\w.-]/g, "_")}.jsonl`);
    if (existsSync(this.file) && !args.fresh) {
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
async function waitOutRateLimit<T>(request: () => Promise<T>): Promise<T> {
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

interface IndexedChunk extends RankedChunk {
  filename: string;
  vector: number[];
}

function embeddingCacheKey(task: string, text: string): string {
  return Cache.key(
    task,
    text,
    process.env.EMBEDDING_TASK_PREFIXES === "true",
    process.env.EMBEDDING_DIMENSIONS,
  );
}

async function buildIndex(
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

async function search(
  question: string,
  index: IndexedChunk[],
  cache: Cache<number[]>,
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
    .slice(0, MAX_K)
    .map(({ chunk }) => chunk);
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

function save(name: string, data: unknown) {
  const dir = path.join(process.cwd(), "eval", "results");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name.replace(/[^\w.-]/g, "_")}.json`);
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`Saved ${path.relative(process.cwd(), file)}`);
}

async function evalRetrieval(
  documents: EvalDocument[],
  questions: EvalQuestion[],
  settings: { chunkSize: number; overlap: number; cache: Cache<number[]> },
) {
  const { chunkSize, overlap, cache } = settings;
  const index = await buildIndex(documents, chunkSize, overlap, cache);
  const ranks: (number | null)[] = [];
  for (const question of questions) {
    ranks.push(
      firstRelevantRank(
        await search(question.question, index, cache),
        question,
      ),
    );
  }
  return {
    chunkSize,
    chunks: index.length,
    "recall@1": round(recallAt(ranks, 1)),
    "recall@3": round(recallAt(ranks, 3)),
    "recall@5": round(recallAt(ranks, 5)),
    "recall@10": round(recallAt(ranks, 10)),
    mrr: round(meanReciprocalRank(ranks)),
  };
}

interface CachedAnswer {
  answer: string;
  promptTokens?: number;
  completionTokens?: number;
  seconds: number;
}

interface AnswerRow {
  id: string;
  question: string;
  expected: string[];
  answer: string;
  answerable: boolean;
  retrieved: boolean;
  correct: boolean;
  abstained: boolean;
  citedSupport: boolean;
  truncated: boolean;
  promptTokens: number;
  seconds: number;
}

async function evalAnswers(
  index: IndexedChunk[],
  questions: EvalQuestion[],
  topK: number,
  embeddingCache: Cache<number[]>,
) {
  const answerCache = new Cache<CachedAnswer>(`answers-${getChatModel()}`);
  const minGapMs = Number(args.rpm) > 0 ? 60_000 / Number(args.rpm) : 0;
  const rows: AnswerRow[] = [];

  for (const question of questions) {
    const sources = (
      await search(question.question, index, embeddingCache)
    ).slice(0, topK);
    const prompt = buildAnswerPrompt(question.question, sources);
    // The context window changes what an Ollama model sees for the same prompt
    const key = Cache.key(prompt, process.env.OLLAMA_CONTEXT_LENGTH);

    let result = answerCache.get(key);
    if (!result) {
      let elapsed = 0;
      const generated = await waitOutRateLimit(async () => {
        const started = performance.now(); // excludes time spent waiting
        const answer = await generateGroundedAnswer(question.question, sources);
        elapsed = performance.now() - started;
        return answer;
      });
      result = { ...generated, seconds: round(elapsed / 1000) };
      answerCache.set(key, result);
      if (elapsed < minGapMs) {
        await new Promise((resolve) => setTimeout(resolve, minGapMs - elapsed));
      }
    }

    const cited = citedSources(result.answer);
    const abstained = isAbstention(result.answer);
    rows.push({
      id: question.id,
      question: question.question,
      expected: question.answers,
      answer: result.answer,
      answerable: question.answerable,
      retrieved: sources.some((source) => isRelevant(source, question)),
      correct:
        question.answerable &&
        !abstained && // "it isn't specified, but..." is not a usable answer
        containsAnswer(result.answer, question.answers),
      abstained,
      citedSupport: cited.some(
        (n) => sources[n - 1] && isRelevant(sources[n - 1], question),
      ),
      // Fewer tokens than words means the server dropped part of the prompt
      truncated:
        result.promptTokens !== undefined &&
        result.promptTokens < countWords(prompt),
      promptTokens: result.promptTokens ?? 0,
      seconds: result.seconds,
    });
    process.stdout.write(`\r${rows.length}/${questions.length} answered`);
  }
  process.stdout.write("\n");

  const answerable = rows.filter((row) => row.answerable);
  const unanswerable = rows.filter((row) => !row.answerable);
  const correct = answerable.filter((row) => row.correct);
  const rate = (items: AnswerRow[], test: (row: AnswerRow) => boolean) =>
    round(mean(items.map((row) => (test(row) ? 1 : 0))));

  return {
    summary: {
      answerable: answerable.length,
      unanswerable: unanswerable.length,
      retrieved: rate(answerable, (row) => row.retrieved),
      correct: rate(answerable, (row) => row.correct),
      correctCitingSupport: rate(correct, (row) => row.citedSupport),
      abstainedWhenUnanswerable: rate(unanswerable, (row) => row.abstained),
      truncatedPrompts: rate(rows, (row) => row.truncated),
      meanPromptTokens: Math.round(mean(rows.map((row) => row.promptTokens))),
      medianSeconds: percentile(
        rows.map((row) => row.seconds),
        0.5,
      ),
      p95Seconds: percentile(
        rows.map((row) => row.seconds),
        0.95,
      ),
    },
    rows,
  };
}

async function main() {
  const command = oneOf("command", positionals[0] ?? "", [
    "retrieval",
    "answers",
  ]);
  const split: Split = oneOf("split", args.split, ["dev", "test"]);
  // Set explicitly so a run never falls back to a paid provider via AI_MODE
  process.env.EMBEDDING_PROVIDER = oneOf("embed", args.embed, [
    "ollama",
    "gemini",
  ]);
  process.env.CHAT_PROVIDER = oneOf("chat", args.chat, ["ollama", "gemini"]);
  if (args.prefixes) {
    process.env.EMBEDDING_TASK_PREFIXES =
      oneOf("prefixes", args.prefixes, ["on", "off"]) === "on"
        ? "true"
        : "false";
  }
  process.env.EMBEDDING_DIMENSIONS ??= "768";

  const chunkSizes = args.chunk.split(",").map((v) => positiveInt("chunk", v));
  const overlap = Number(args.overlap);
  const { documents, answerable, unanswerable } = await loadDataset(split);
  const settings = {
    split,
    embeddingModel: getEmbeddingModel(),
    taskPrefixes: process.env.EMBEDDING_TASK_PREFIXES === "true",
    overlap,
  };
  const variant = settings.taskPrefixes ? "prefixes" : "plain";
  // One file per variant, so both can run at the same time
  const cache = new Cache<number[]>(
    `embeddings-${settings.embeddingModel}-${variant}`,
  );

  if (command === "retrieval") {
    const results = [];
    for (const chunkSize of chunkSizes) {
      results.push(
        await evalRetrieval(documents, answerable, {
          chunkSize,
          overlap,
          cache,
        }),
      );
    }
    console.log(settings);
    console.table(results);
    save(`retrieval-${split}-${settings.embeddingModel}-${variant}`, {
      ...settings,
      documents: documents.length,
      questions: answerable.length,
      results,
    });
    return;
  }

  const topK = Math.min(MAX_K, positiveInt("top-k", args["top-k"]));
  const limit = positiveInt("limit", args.limit);
  const [chunkSize] = chunkSizes;
  const index = await buildIndex(documents, chunkSize, overlap, cache);
  const questions = [
    ...answerable.slice(0, limit),
    ...unanswerable.slice(0, Math.ceil(limit / 3)),
  ];
  const { summary, rows } = await evalAnswers(index, questions, topK, cache);
  const run = { ...settings, chatModel: getChatModel(), chunkSize, topK };
  console.log(run);
  console.table(summary);
  save(
    `answers-${split}-${run.chatModel}-${settings.embeddingModel}-${variant}-${chunkSize}w-k${topK}`,
    { ...run, summary, rows },
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
