import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { preprocessText } from "../lib/ai/processing";
import type { GoldAnswer } from "./metrics";

// SQuAD 2.0 dev set (Rajpurkar et al., CC BY-SA 4.0): human-written questions
// over Wikipedia articles, including questions with no answer in the text.
// Downloaded on first use and pinned by checksum so results are comparable.
const SQUAD_URL =
  "https://rajpurkar.github.io/SQuAD-explorer/dataset/dev-v2.0.json";
const SQUAD_SHA256 =
  "80a5225e94905956a6446d296ca1093975c4d3b3260f1d6c8f68bc2ab77182d8";

const DOCUMENT_COUNT = 12;
const ANSWERABLE_PER_SPLIT = 120;
const UNANSWERABLE_PER_SPLIT = 30;

export const CACHE_DIR = path.join(process.cwd(), "eval", ".cache");

export type Split = "dev" | "test";

export interface EvalDocument {
  docId: string;
  filename: string;
  text: string;
}

export interface EvalQuestion extends GoldAnswer {
  id: string;
  question: string;
  answerable: boolean;
}

interface SquadArticle {
  title: string;
  paragraphs: {
    context: string;
    qas: {
      id: string;
      question: string;
      is_impossible: boolean;
      answers: { text: string }[];
    }[];
  }[];
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

// Ordering by hash gives a fixed pseudo-random sample without cherry-picking
export function byHash<T>(items: T[], key: (item: T) => string): T[] {
  return items
    .map((item) => ({ item, hash: sha256(key(item)) }))
    .sort((a, b) => (a.hash < b.hash ? -1 : 1))
    .map(({ item }) => item);
}

async function loadSquad(): Promise<SquadArticle[]> {
  const file = path.join(CACHE_DIR, "squad-dev-v2.0.json");
  if (!existsSync(file)) {
    console.log("Downloading SQuAD 2.0 dev set (4 MB)...");
    const response = await fetch(SQUAD_URL);
    if (!response.ok) {
      throw new Error(`SQuAD download failed: HTTP ${response.status}`);
    }
    const body = Buffer.from(await response.arrayBuffer());
    if (sha256(body) !== SQUAD_SHA256) {
      throw new Error("SQuAD checksum mismatch: the hosted file has changed");
    }
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(file, body);
  }
  return JSON.parse(readFileSync(file, "utf8")).data;
}

export async function loadDataset(split: Split): Promise<{
  documents: EvalDocument[];
  answerable: EvalQuestion[];
  unanswerable: EvalQuestion[];
}> {
  const articles = byHash(await loadSquad(), (a) => a.title).slice(
    0,
    DOCUMENT_COUNT,
  );
  const documents: EvalDocument[] = [];
  const questions: EvalQuestion[] = [];

  for (const article of articles) {
    const docId = article.title;
    let text = "";
    for (const paragraph of article.paragraphs) {
      const context = preprocessText(paragraph.context);
      const start = text.length === 0 ? 0 : text.length + 1;
      text = text.length === 0 ? context : `${text} ${context}`;
      for (const qa of paragraph.qas) {
        questions.push({
          id: qa.id,
          docId,
          question: qa.question.trim(),
          answerable: !qa.is_impossible,
          answers: qa.is_impossible
            ? []
            : [...new Set(qa.answers.map((a) => preprocessText(a.text)))],
          start,
          end: start + context.length,
        });
      }
    }
    documents.push({ docId, filename: `${docId}.txt`, text });
  }

  // dev is for choosing settings, test only for reporting them
  const pick = (answerable: boolean, size: number) => {
    const pool = byHash(
      questions.filter((q) => q.answerable === answerable),
      (q) => q.id,
    );
    return split === "dev" ? pool.slice(0, size) : pool.slice(size, size * 2);
  };

  return {
    documents,
    answerable: pick(true, ANSWERABLE_PER_SPLIT),
    unanswerable: pick(false, UNANSWERABLE_PER_SPLIT),
  };
}
