"use client";

import { useEffect, useRef } from "react";
import { gsap, prefersStill, ScrollTrigger } from "@/lib/motion";
import type { PaperSceneOptions, PaperScene as Scene } from "@/lib/paper-scene";
import { cn } from "@/lib/utils";

type Arrangement = Omit<PaperSceneOptions, "still">;

const ARRANGEMENTS: Record<string, Arrangement> = {
  // Right of the headline
  hero: {
    near: [
      [0.4, 0.1, 1.6, 2.9],
      [0.86, 0.5, 0, 2.7],
      [0.8, -0.52, 0.8, 2.6],
      [0.17, -0.74, -0.6, 2.4],
      [0.3, 0.86, -1.2, 2.5],
    ],
    far: 30,
    calm: [-1, 0, -0.02],
  },
  // Under it, on a phone
  heroTall: {
    near: [
      [-0.4, -0.78, 1, 2],
      [0.55, -0.74, 0.4, 2],
      [0.05, -1.02, 1.6, 2],
    ],
    far: 16,
    calm: [0, 1, 0.3],
  },
  // Behind something else
  around: {
    near: [
      [-0.85, 0.62, -1.5, 2.6],
      [0.8, 0.7, -1, 2.6],
      [0.92, -0.42, -0.5, 2.7],
      [-0.7, -0.85, -1.5, 2.5],
      [-0.5, 1.15, -6, 2.6],
      [1.35, 0.1, -6, 2.6],
      [-1.4, -0.2, -5, 2.6],
      [0.4, -1.3, -6, 2.6],
    ],
    far: 0,
  },
  // Beside a form, right of its logo and text
  panel: {
    near: [
      [0.85, 0.66, -1.5, 2.3],
      [0.55, -0.62, -0.5, 2.3],
      [1.05, -0.1, -3, 2.4],
      [-0.55, 0.42, -4, 2.4],
      [-0.75, -0.6, -4, 2.4],
    ],
    far: 12,
    calm: [-1, 0, 0.1],
  },
  // By itself, in a corner of the app
  few: {
    near: [
      [-0.35, 0.15, 1.4, 3.6],
      [0.5, 0.42, -0.5, 3.2],
      [0.42, -0.5, 0.6, 3.2],
    ],
    far: 0,
  },
};

interface PaperSceneProps {
  arrangement: "hero" | "around" | "panel" | "few";
  // Pages fall as this part of the page is scrolled away
  drops?: boolean;
  // Its background colour is the air the far pages fade into
  className?: string;
}

// Decoration only: without WebGL the page is complete, just plainer
export function PaperScene({ arrangement, drops, className }: PaperSceneProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    let scene: Scene | undefined;
    let trigger: ScrollTrigger | undefined;
    let gone = false;

    const start = async () => {
      const { createPaperScene } = await import("@/lib/paper-scene");
      if (gone) return;
      const tall = container.clientWidth < container.clientHeight;
      const still = prefersStill();
      const created = await createPaperScene(container, {
        ...ARRANGEMENTS[
          arrangement === "hero" && tall ? "heroTall" : arrangement
        ],
        still,
      });
      if (gone) {
        created.dispose();
        return;
      }
      scene = created;
      gsap.to(container, { opacity: 1, duration: 0.6 });
      if (drops && !still) {
        trigger = ScrollTrigger.create({
          trigger: container,
          start: "top top",
          end: "bottom top",
          onUpdate: ({ progress }) => created.dropTo(progress),
        });
      }
    };

    // Three.js is only fetched when the scene is about to be seen
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        start().catch((error) => console.warn("No 3D scene:", error));
      },
      { rootMargin: "400px" },
    );
    observer.observe(container);

    return () => {
      gone = true;
      observer.disconnect();
      trigger?.kill();
      scene?.dispose();
    };
  }, [arrangement, drops]);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={cn("pointer-events-none opacity-0", className)}
    />
  );
}
