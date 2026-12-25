"use client";

import { type ReactNode, useRef } from "react";
import { gsap, SplitText, useMotion } from "@/lib/motion";

// A heading whose lines rise into place when it comes into view
export function RevealHeading({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);

  useMotion(() => {
    SplitText.create(ref.current, {
      type: "lines",
      mask: "lines",
      autoSplit: true, // again when the font or the width changes
      onSplit: ({ lines }) =>
        gsap.from(lines, {
          yPercent: 105,
          duration: 0.9,
          ease: "power4.out",
          stagger: 0.09,
          scrollTrigger: { trigger: ref.current, start: "top 85%", once: true },
        }),
    });
  });

  return (
    <h2 ref={ref} className={className}>
      {children}
    </h2>
  );
}

// Rows that arrive one after another, each under a line that is drawn
export function RevealRows({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDListElement>(null);

  useMotion(() => {
    for (const row of ref.current?.children ?? []) {
      const line = row.querySelector("[data-line]");
      gsap
        .timeline({
          scrollTrigger: { trigger: row, start: "top 88%", once: true },
        })
        .from(line, { scaleX: 0, duration: 1, ease: "power3.inOut" })
        .from(
          row.querySelectorAll("dt, dd"),
          {
            y: 24,
            opacity: 0,
            duration: 0.7,
            ease: "power3.out",
            stagger: 0.1,
          },
          0.25,
        );
    }
  });

  return (
    <dl ref={ref} className={className}>
      {children}
    </dl>
  );
}
