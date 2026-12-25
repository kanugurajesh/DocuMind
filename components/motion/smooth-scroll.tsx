"use client";

import Lenis from "lenis";
import { useEffect } from "react";
import { gsap, prefersStill, ScrollTrigger } from "@/lib/motion";

// Smooth scrolling for a page that scrolls as a whole
export function SmoothScroll() {
  useEffect(() => {
    if (prefersStill()) return;
    const lenis = new Lenis({
      anchors: true,
      // Parts that scroll by themselves, and dialogs, which lock the page
      allowNestedScroll: true,
      prevent: () => getComputedStyle(document.body).overflowY === "hidden",
    });
    const raf = (seconds: number) => lenis.raf(seconds * 1000);
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add(raf);
    return () => {
      gsap.ticker.remove(raf);
      lenis.destroy();
    };
  }, []);

  return null;
}
