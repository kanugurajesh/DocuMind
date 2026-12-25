import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useEffect, useLayoutEffect } from "react";

gsap.registerPlugin(ScrollTrigger, SplitText);

export { gsap, ScrollTrigger, SplitText };

export const prefersStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const useClientLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

// GSAP animations that are undone when the component goes. They are skipped
// for people who ask for less motion, so the page must be complete without.
export function useMotion(
  animate: () => unknown, // may return a cleanup
  dependencies: React.DependencyList = [],
) {
  useClientLayoutEffect(() => {
    if (prefersStill()) return;
    const context = gsap.context(animate);
    return () => context.revert();
  }, dependencies);
}
