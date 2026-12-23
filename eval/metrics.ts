// Pure scoring functions for the RAG eval. No I/O, so they are unit-tested.

export interface RankedChunk {
  docId: string;
  text: string;
  startPosition: number;
  endPosition: number;
}

export interface GoldAnswer {
  docId: string;
  answers: string[]; // accepted phrasings; empty when unanswerable
  start: number; // character range of the source paragraph in the document
  end: number;
}

// SQuAD-style normalization: case, punctuation and articles don't matter
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\b(a|an|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function containsAnswer(text: string, answers: string[]): boolean {
  const haystack = ` ${normalize(text)} `;
  return answers.some((answer) => {
    const needle = normalize(answer);
    return needle.length > 0 && haystack.includes(` ${needle} `);
  });
}

// A chunk is relevant only if it overlaps the paragraph the question was
// written from AND still contains the answer, so an answer cut in half at a
// chunk boundary, or the same word elsewhere in the document, doesn't count.
export function isRelevant(chunk: RankedChunk, gold: GoldAnswer): boolean {
  return (
    chunk.docId === gold.docId &&
    chunk.startPosition < gold.end &&
    chunk.endPosition > gold.start &&
    containsAnswer(chunk.text, gold.answers)
  );
}

// 1-based rank of the first relevant chunk, or null if none was retrieved
export function firstRelevantRank(
  chunks: RankedChunk[],
  gold: GoldAnswer,
): number | null {
  const index = chunks.findIndex((chunk) => isRelevant(chunk, gold));
  return index === -1 ? null : index + 1;
}

export function recallAt(ranks: (number | null)[], k: number): number {
  return mean(ranks.map((rank) => (rank !== null && rank <= k ? 1 : 0)));
}

export function meanReciprocalRank(ranks: (number | null)[]): number {
  return mean(ranks.map((rank) => (rank === null ? 0 : 1 / rank)));
}

// Source numbers cited as [Source 2], "Source 2", [Source 2 - file.txt] or
// [Sources 1, 3]
export function citedSources(answer: string): number[] {
  const cited = new Set<number>();
  const pattern =
    /\bsources?\s+(\d+(?:\s*(?:,|and|&)+\s*(?:sources?\s+)?\d+\b)*)/gi;
  for (const [, numbers] of answer.matchAll(pattern)) {
    for (const n of numbers.match(/\d+/g) ?? []) cited.add(Number(n));
  }
  return [...cited];
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
}

// Two-sided sign test on paired outcomes (exact McNemar): the chance of a split
// at least this lopsided if both systems were equally good
export function signTest(gained: number, lost: number): number {
  const n = gained + lost;
  let tail = 0;
  let ways = 1; // n choose k
  for (let k = 0; k <= Math.min(gained, lost); k++) {
    tail += ways;
    ways = (ways * (n - k)) / (k + 1);
  }
  return Math.min(1, (2 * tail) / 2 ** n);
}
