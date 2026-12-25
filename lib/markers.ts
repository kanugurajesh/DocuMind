import type { CSSProperties } from "react";

const MARKERS = 5;

// The highlighter for the nth source of an answer, counting from 1
export function markerStyle(position: number): CSSProperties {
  const marker = ((position - 1) % MARKERS) + 1;
  return { "--marker": `var(--color-marker-${marker})` } as CSSProperties;
}
