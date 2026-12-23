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

const ABSTAIN_PATTERNS = [
  /\b(?:does|do|did) not (?:\w+ ){0,3}(?:contain|provide|mention|specify|include|state|say|indicate|address|discuss|give|have)\b/,
  /\b(?:doesn't|don't|didn't) (?:\w+ ){0,3}(?:contain|provide|mention|specify|include|state|say|indicate|address|discuss|give|have)\b/,
  /\b(?:no|not enough|insufficient) (?:\w+ ){0,3}(?:information|mention|evidence|details?|context)\b/,
  /\b(?:cannot|can't|unable to|not possible to) (?:\w+ ){0,2}(?:answer|determine|find|say|provide|identify)\b/,
  /\b(?:is|are|was|were) not (?:\w+ )?(?:mentioned|provided|specified|stated|given|included|discussed|available|found)\b/,
];

// Did the model say the documents don't answer the question?
export function isAbstention(answer: string): boolean {
  const text = answer.toLowerCase().replace(/[’‘]/g, "'");
  return ABSTAIN_PATTERNS.some((pattern) => pattern.test(text));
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
