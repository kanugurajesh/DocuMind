// Finds the sentences of a passage that an answer most likely rests on, by the
// words they share. It is only a guide for the eye: the reader still sees the
// whole passage.

export interface PassagePart {
  text: string;
  marked: boolean;
}

const COMMON = new Set(
  "a about after all also an and any are as at be been before but by can did do does every for from had has have he her his how in into is it its more most no not of on one only or other our over per she so some such than that the their them then there these they this those to up was we were what when where which while who will with would you your according source sources passage document documents".split(
    " ",
  ),
);

function words(text: string): Set<string> {
  const found = text.toLowerCase().match(/[\p{L}\p{N}]+(?:[.,]\p{N}+)*/gu);
  return new Set((found ?? []).filter((word) => !COMMON.has(word)));
}

function sentences(text: string): string[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
  return [...segmenter.segment(text)].map(({ segment }) => segment);
}

// The lines of an answer that cite a source, given with the links that
// linkCitations made
export function citingText(markdown: string, source: number): string {
  return markdown
    .split("\n")
    .filter((line) => line.includes(`(#source-${source})`))
    .join("\n")
    .replace(/\[Source \d+\]\(#source-\d+\)/g, " ");
}

export function markPassage(passage: string, claim: string): PassagePart[] {
  const parts = sentences(passage);
  const claimed = words(claim);
  const shared = parts.map((part) =>
    [...words(part)].filter((word) => claimed.has(word)),
  );

  // A word found all over the passage says little about any one sentence
  const spread = new Map<string, number>();
  for (const word of shared.flat()) {
    spread.set(word, (spread.get(word) ?? 0) + 1);
  }
  const scores = shared.map((found) =>
    found.length < 2
      ? 0
      : found.reduce((sum, word) => sum + 1 / (spread.get(word) ?? 1), 0),
  );
  // The best sentence, and a second one if it comes close
  const [best = 0, second = 0] = [...scores].sort((a, b) => b - a);
  const enough = Math.max(best * 0.6, second);

  return parts.map((text, index) => ({
    text,
    marked: best > 0 && scores[index] >= enough,
  }));
}
