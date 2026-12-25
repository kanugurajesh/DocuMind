"use client";

import { useLayoutEffect, useRef } from "react";
import { gsap, prefersStill } from "@/lib/motion";
import type { DocumentListProps } from "@/types";
import { DocumentRow } from "./DocumentRow";

export function DocumentList({
  documents,
  onDocumentDelete,
  onDocumentReprocess,
}: DocumentListProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const placesRef = useRef(new Map<Element, number>());
  const order = documents.map(({ docId }) => docId).join();

  // New rows come in one after another, and the others move to their new place
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when rows come, go or move
  useLayoutEffect(() => {
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    const before = placesRef.current;
    gsap.killTweensOf(rows);
    gsap.set(rows, { clearProps: "all" });
    placesRef.current = new Map(rows.map((row) => [row, row.offsetTop]));
    if (prefersStill()) return;

    let arrived = 0;
    for (const row of rows) {
      const place = before.get(row);
      if (place === undefined) {
        gsap.from(row, {
          y: 28,
          rotation: -0.6,
          opacity: 0,
          duration: 0.55,
          ease: "power3.out",
          delay: arrived++ * 0.06,
          clearProps: "all",
        });
      } else if (place !== row.offsetTop) {
        gsap.from(row, {
          y: place - row.offsetTop,
          duration: 0.45,
          ease: "power3.inOut",
          clearProps: "all",
        });
      }
    }
  }, [order]);

  return (
    <ul ref={listRef} className="page relative divide-y divide-border">
      {documents.map((document) => (
        <DocumentRow
          key={document.docId}
          document={document}
          onDelete={onDocumentDelete}
          onReprocess={onDocumentReprocess}
        />
      ))}
    </ul>
  );
}
