import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { preprocessText } from "../lib/ai/processing";
import {
  byHash,
  CACHE_DIR,
  type EvalDocument,
  type EvalQuestion,
  type Split,
} from "./dataset";

// MuSiQue-Answerable dev set (Trivedi et al. 2022, CC BY 4.0): questions built
// by chaining facts from different Wikipedia paragraphs, so that each step
// needs the answer to the one before. Pinned to a commit and by checksum.
const MUSIQUE_URL =
  "https://huggingface.co/datasets/dgslibisey/MuSiQue/resolve/c8f4f8c9465fb69d31a8eae894c3fd509c4ca321/musique_ans_v1.0_dev.jsonl";
const MUSIQUE_SHA256 =
  "15fa63794d18a94ce12411aca6e2327e65b6e83b0b1490efab3f1962e48abf3b";

const SPLIT_SIZES: Record<Split, number> = { dev: 20, test: 50 };

export interface MultiStepQuestion extends EvalQuestion {
  goldDocIds: string[]; // the paragraphs needed, one per step
}

interface MusiqueRow {
  id: string; // starts with the number of steps, e.g. "3hop1__..."
  question: string;
  answer: string;
  answer_aliases: string[];
  paragraphs: {
    title: string;
    paragraph_text: string;
    is_supporting: boolean;
  }[];
}

async function loadRows(): Promise<MusiqueRow[]> {
  const file = path.join(CACHE_DIR, "musique-ans-v1.0-dev.jsonl");
  if (!existsSync(file)) {
    console.log("Downloading MuSiQue dev set...");
    const response = await fetch(MUSIQUE_URL);
    if (!response.ok) {
      throw new Error(`MuSiQue download failed: HTTP ${response.status}`);
    }
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  const body = readFileSync(file);
  const checksum = createHash("sha256").update(body).digest("hex");
  if (checksum !== MUSIQUE_SHA256) {
    throw new Error(`MuSiQue checksum mismatch: got ${checksum}`);
  }
  return body
    .toString("utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export async function loadMusique(split: Split): Promise<{
  documents: EvalDocument[];
  questions: MultiStepQuestion[];
}> {
  // 3 and 4 step questions, sampled by hash rather than picked by hand
  const sample = byHash(
    (await loadRows()).filter((row) => /^[34]hop/.test(row.id)),
    (row) => row.id,
  ).slice(0, SPLIT_SIZES.dev + SPLIT_SIZES.test);

  // All paragraphs (20 per question, most of them misleading) are indexed
  // together, because a real user's documents aren't sorted by question
  const documents = new Map<string, EvalDocument>();
  const docIdOf = (paragraph: MusiqueRow["paragraphs"][0]) =>
    createHash("sha256")
      .update(`${paragraph.title}\n${paragraph.paragraph_text}`)
      .digest("hex")
      .slice(0, 16);
  for (const paragraph of sample.flatMap((row) => row.paragraphs)) {
    documents.set(docIdOf(paragraph), {
      docId: docIdOf(paragraph),
      filename: `${paragraph.title}.txt`,
      text: preprocessText(paragraph.paragraph_text),
    });
  }

  const rows =
    split === "dev"
      ? sample.slice(0, SPLIT_SIZES.dev)
      : sample.slice(SPLIT_SIZES.dev);
  return {
    documents: [...documents.values()],
    questions: rows.map((row) => {
      const goldDocIds = row.paragraphs
        .filter((paragraph) => paragraph.is_supporting)
        .map(docIdOf);
      return {
        id: row.id,
        question: row.question.trim(),
        answerable: true,
        answers: [row.answer, ...row.answer_aliases],
        goldDocIds,
        // Paragraph positions are only needed for SQuAD's stricter check
        docId: goldDocIds[0],
        start: 0,
        end: Number.POSITIVE_INFINITY,
      };
    }),
  };
}
