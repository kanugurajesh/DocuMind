// Models write citations in several ways: [Source 3], [Source 3, 8],
// [Source 3, Source 8], [Sources 3 and 8], [Source 3 - report.txt]
const CITATION = /\[(Sources?\s+\d[^\]\n]*)\](?!\()/gi;
const NUMBER = String.raw`\d+(?:[-–]\d+)?`;
const NUMBER_LIST = new RegExp(
  String.raw`Sources?\s+(${NUMBER}(?:(?:\s*(?:,|;|&|and))+\s*${NUMBER})*)`,
  "gi",
);

function citedNumbers(citation: string, sourceCount: number): number[] {
  const numbers = new Set<number>();
  for (const [, list] of citation.matchAll(NUMBER_LIST)) {
    for (const [, from, to] of list.matchAll(/(\d+)(?:[-–](\d+))?/g)) {
      const last = Math.min(Number(to ?? from), Number(from) + 50);
      for (let n = Number(from); n <= last; n++) {
        if (n >= 1 && n <= sourceCount) numbers.add(n);
      }
    }
  }
  return [...numbers];
}

// Turn citations into Markdown links to #source-N, and list the ones used.
// Numbers that match no source are left as plain text.
export function linkCitations(
  answer: string,
  sourceCount: number,
): { markdown: string; cited: number[] } {
  const cited = new Set<number>();
  const markdown = answer.replace(CITATION, (original, citation: string) => {
    const numbers = citedNumbers(citation, sourceCount);
    if (numbers.length === 0) return original;
    for (const n of numbers) cited.add(n);
    return numbers.map((n) => `[Source ${n}](#source-${n})`).join(" ");
  });
  return { markdown, cited: [...cited].sort((a, b) => a - b) };
}
