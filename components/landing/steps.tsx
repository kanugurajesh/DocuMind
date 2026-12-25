"use client";

import { type ReactNode, useRef } from "react";
import { gsap, useMotion } from "@/lib/motion";

const PAGE = "M0 0h34l12 12v50h-46Z";
const LINES = "M10 24h26M10 34h26M10 44h16";

function Page({ x, y, turn }: { x: number; y: number; turn: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn} 23 31)`}>
      <g data-part="page">
        <path d={PAGE} className="fill-white stroke-foreground" />
        <path d={LINES} className="stroke-input" strokeWidth="3" />
      </g>
    </g>
  );
}

// Each drawing is complete by itself; the animation only builds it up
const STEPS: Array<{
  title: string;
  description: string;
  drawing: ReactNode;
  animate: (parts: (name: string) => Element[]) => gsap.core.Timeline;
}> = [
  {
    title: "Add your files",
    description:
      "PDF, Word or plain text, up to 4.5 MB each. Documind reads them in the background and tells you when they're ready.",
    drawing: (
      <>
        <Page x={62} y={26} turn={-9} />
        <Page x={98} y={14} turn={2} />
        <Page x={136} y={24} turn={11} />
        <path
          data-part="tray"
          d="M30 78h40l10 18h84l10-18h40v44a6 6 0 0 1-6 6h-172a6 6 0 0 1-6-6Z"
          className="fill-white stroke-foreground"
        />
      </>
    ),
    animate: (parts) =>
      gsap
        .timeline()
        .from(parts("tray"), { y: 24, opacity: 0, duration: 0.5 })
        .from(
          parts("page"),
          {
            y: -90,
            rotation: -30,
            opacity: 0,
            transformOrigin: "50% 50%",
            duration: 0.8,
            ease: "bounce.out",
            stagger: 0.16,
          },
          0.2,
        ),
  },
  {
    title: "Ask in your own words",
    description:
      "It searches by meaning, not by matching words. If the first search leaves a gap, it searches again with what it learned.",
    drawing: (
      <>
        <rect
          data-part="box"
          x="8"
          y="40"
          width="224"
          height="52"
          rx="12"
          className="fill-white stroke-foreground"
        />
        <text
          x="26"
          y="72"
          className="fill-foreground text-[15px] font-semibold"
        >
          {[..."Who runs the quay?"].map((letter, index) => (
            <tspan
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed text
              key={index}
              data-part="letter"
            >
              {letter}
            </tspan>
          ))}
        </text>
        <g data-part="send">
          <rect
            x="194"
            y="52"
            width="28"
            height="28"
            rx="8"
            className="fill-primary"
          />
          <path
            d="M208 73v-13m-6 6 6-6 6 6"
            className="stroke-white"
            strokeWidth="2.5"
          />
        </g>
      </>
    ),
    animate: (parts) =>
      gsap
        .timeline()
        .from(parts("box"), {
          scaleX: 0.2,
          opacity: 0,
          transformOrigin: "0% 50%",
          duration: 0.6,
          ease: "power3.out",
        })
        .from(parts("letter"), { opacity: 0, duration: 0.01, stagger: 0.045 })
        .from(parts("send"), {
          scale: 0,
          transformOrigin: "50% 50%",
          duration: 0.5,
          ease: "back.out(2.5)",
        }),
  },
  {
    title: "Check the passage",
    description:
      "Every number in an answer opens the text it came from. If your files don't cover a question, the answer says so.",
    drawing: (
      <>
        <path
          data-part="sheet"
          d="M66 8h108l22 22v98h-130Z"
          className="fill-white stroke-foreground"
        />
        <g data-part="mark" strokeWidth="15" className="stroke-marker-1">
          <path d="M84 66h94" />
          <path d="M84 84h58" />
        </g>
        <path
          d="M84 30h64M84 48h94M84 66h94M84 84h58M84 102h94"
          className="stroke-foreground"
          strokeWidth="3"
          opacity="0.75"
        />
        <g data-part="number">
          <rect
            x="24"
            y="58"
            width="30"
            height="30"
            rx="7"
            className="fill-marker-1 stroke-foreground"
          />
          <text
            x="39"
            y="79"
            textAnchor="middle"
            className="fill-foreground text-[16px] font-bold"
          >
            1
          </text>
        </g>
      </>
    ),
    animate: (parts) =>
      gsap
        .timeline()
        .from(parts("sheet"), { y: 30, opacity: 0, duration: 0.5 })
        .from(parts("number"), {
          scale: 0,
          transformOrigin: "50% 50%",
          duration: 0.5,
          ease: "back.out(2.5)",
        })
        .from(
          parts("mark").flatMap((group) => [...group.children]),
          {
            scaleX: 0,
            transformOrigin: "0% 50%",
            duration: 0.5,
            ease: "power2.inOut",
            stagger: 0.4,
          },
        ),
  },
];

export function Steps() {
  const ref = useRef<HTMLOListElement>(null);

  useMotion(() => {
    [...(ref.current?.children ?? [])].forEach((step, index) => {
      const timeline = STEPS[index].animate((name) => [
        ...step.querySelectorAll(`[data-part="${name}"]`),
      ]);
      gsap
        .timeline({
          delay: index * 0.25,
          scrollTrigger: { trigger: step, start: "top 80%", once: true },
        })
        .add(timeline);
    });
  });

  return (
    <ol ref={ref} className="grid gap-12 md:grid-cols-3">
      {STEPS.map(({ title, description, drawing }, index) => (
        <li key={title}>
          <svg
            viewBox="0 0 240 140"
            fill="none"
            strokeWidth="1.75"
            strokeLinejoin="round"
            aria-hidden="true"
            className="mb-6 w-full max-w-64 overflow-visible"
          >
            {drawing}
          </svg>
          <h3 className="mb-2 text-xl font-bold">
            {index + 1}. {title}
          </h3>
          <p className="max-w-prose leading-relaxed text-muted-foreground">
            {description}
          </p>
        </li>
      ))}
    </ol>
  );
}
