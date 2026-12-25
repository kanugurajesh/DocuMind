import type { TokenCount } from "./usage";

// US dollars per million tokens on the paid tier, checked on 2026-12-25 at
// https://ai.google.dev/gemini-api/docs/pricing. Output includes reasoning.
const PRICES: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-embedding-001": { input: 0.15, output: 0 },
};

// In US dollars, or null if the model's price isn't listed above
export function costOf(
  model: string,
  { inputTokens, outputTokens }: TokenCount,
): number | null {
  const price = PRICES[model];
  if (!price) return null;
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}
