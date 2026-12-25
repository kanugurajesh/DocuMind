"use client";

import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { markerStyle } from "@/lib/markers";
import { SAMPLE_QUESTION } from "@/lib/sample-documents";
import { cn } from "@/lib/utils";

// Excerpts from the files in public/examples, word for word. The parts with an
// id are the ones an answer can rest on.
type Part = string | { id: string; text: string };

const PAGES: Array<{ file: string; className: string; text: Part[] }> = [
  {
    file: "festival-handbook.txt",
    className: "lg:mr-16 lg:-rotate-1",
    text: [
      {
        id: "marta",
        text: "Marta Oliveira has coordinated the volunteer programme since 2016.",
      },
      " She leads a team of 140 volunteers, organised into five crews. […] ",
      {
        id: "kits",
        text: "All lantern kits are supplied by Brightwater Paper.",
      },
      " The kits use a battery light, because open flames have been banned on the quay since 2009.",
    ],
  },
  {
    file: "supplier-review.txt",
    className: "lg:ml-16 lg:rotate-[0.8deg]",
    text: [
      "Brightwater Paper scored nine for quality and nine for delivery. It is a family business founded by Idris Vaughan, and ",
      {
        id: "mill",
        text: "it operates from a converted mill in Calder Bridge.",
      },
      " It makes recycled paper goods for schools, museums and public events.",
    ],
  },
  {
    file: "calder-bridge-profile.txt",
    className: "lg:mx-8 lg:-rotate-[0.5deg]",
    text: [
      "The river rose 3.6 metres in the winter of 2020 and damaged 112 homes. ",
      {
        id: "barrier",
        text: "A flood barrier upstream of the old bridge was completed in 2023 at a cost of 14 million euros",
      },
      ", and the town has not flooded since.",
    ],
  },
];

interface Example {
  question: string;
  // "after" is the punctuation that must stay on the number's line
  answer: Array<{ text: string; source?: string; after?: string }>;
}

const EXAMPLES: Example[] = [
  {
    question: SAMPLE_QUESTION,
    answer: [
      {
        text: "14 million euros. The kits come from Brightwater Paper",
        source: "kits",
        after: ",",
      },
      {
        text: " which works from a mill in Calder Bridge",
        source: "mill",
        after: ".",
      },
      {
        text: " That town's flood barrier was finished in 2023 at that cost",
        source: "barrier",
        after: ".",
      },
    ],
  },
  {
    question: "Who coordinates the festival volunteers?",
    answer: [
      {
        text: "Marta Oliveira. She has run the volunteer programme since 2016",
        source: "marta",
        after: ".",
      },
    ],
  },
  {
    question: "What is the capital of Mongolia?",
    answer: [
      {
        text: "Your documents don't say. Documind answers only from your files.",
      },
    ],
  },
];

const LANDED = 1200; // when the pages have come to rest
const STEP = 700;
const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

export function Demo() {
  // "start" is when the first passage is marked: at first, once the pages lie
  const [{ selected, start }, setExample] = useState({
    selected: 0,
    start: LANDED,
  });
  const deskRef = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const [threads, setThreads] = useState<string[]>([]);
  const [waiting, setWaiting] = useState(true); // to be scrolled to
  const [landed, setLanded] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const example = EXAMPLES[selected];
  const sources = example.answer.flatMap(({ source }) => source ?? []);

  // Join each number in the answer to its passage, across the gap between the
  // two so that no text is crossed out. On small screens there is no gap, and
  // the colours do it alone.
  const measure = useCallback(() => {
    const desk = deskRef.current;
    const answer = answerRef.current;
    if (!desk || !answer || !landed) return;
    const origin = desk.getBoundingClientRect();
    const x1 = answer.getBoundingClientRect().right - origin.left;
    const paths: string[] = [];
    for (const cite of desk.querySelectorAll<HTMLElement>("[data-cite]")) {
      const mark = desk.querySelector(`[data-mark="${cite.dataset.cite}"]`);
      const page = mark?.closest("figure");
      const line = [...(mark?.getClientRects() ?? [])].at(-1);
      if (!page || !line) continue;
      const from = cite.getBoundingClientRect();
      const x2 = page.getBoundingClientRect().left - origin.left + 3;
      if (x2 < x1 + 24) continue;
      const y1 = from.top + from.height / 2 - origin.top;
      const y2 = line.top + line.height / 2 - origin.top;
      const middle = (x1 + x2) / 2;
      paths.push(`M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`);
    }
    setThreads(paths);
  }, [landed]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: another example moves the marks
  useLayoutEffect(measure, [measure, selected]);

  useEffect(() => {
    const desk = deskRef.current;
    if (!desk) return;
    const observer = new ResizeObserver(measure);
    observer.observe(desk);
    document.fonts?.ready.then(measure);
    return () => observer.disconnect();
  }, [measure]);

  // Everything starts when the demo comes into view
  useEffect(() => {
    if (!deskRef.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setWaiting(false),
      { rootMargin: "0px 0px -30%" },
    );
    observer.observe(deskRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (waiting) return;
    const timeout = setTimeout(() => setLanded(true), LANDED);
    return () => clearTimeout(timeout);
  }, [waiting]);

  // The threads are only put in place once the pages have landed
  const threadStart = start === LANDED ? 0 : start;
  const dim = (source: string) => active !== null && active !== source;

  return (
    <div
      ref={deskRef}
      data-waiting={waiting || undefined}
      className="relative grid items-center gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20"
    >
      <div>
        <div
          ref={answerRef}
          className="page land min-h-60 p-6 text-foreground sm:p-8"
          aria-live="polite"
        >
          <p className="text-xl font-bold leading-snug tracking-tight sm:text-2xl">
            {example.question}
          </p>
          <p key={selected} className="mt-4 text-lg leading-relaxed">
            {example.answer.map(({ text, source, after }, index) => (
              <span
                key={text}
                className="enter"
                style={delay(start + index * STEP - 200)}
              >
                {text}
                {source && (
                  <span className="whitespace-nowrap">
                    {" "}
                    <span
                      className="cite"
                      data-cite={source}
                      onPointerEnter={() => setActive(source)}
                      onPointerLeave={() => setActive(null)}
                      style={markerStyle(index + 1)}
                    >
                      {index + 1}
                    </span>
                    {after}
                  </span>
                )}
              </span>
            ))}
          </p>
        </div>

        <fieldset className="mt-6">
          <legend className="mb-2 text-white/85">Try another question</legend>
          {EXAMPLES.map(({ question }, index) => (
            <button
              key={question}
              type="button"
              aria-pressed={index === selected}
              onClick={() => {
                setExample({ selected: index, start: landed ? 300 : LANDED });
                setWaiting(false);
              }}
              className={cn(
                "block w-full rounded-lg px-3 py-2.5 text-left font-medium text-white transition-colors focus-visible:outline-white",
                index === selected ? "bg-white/20" : "hover:bg-white/10",
              )}
            >
              {question}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="space-y-5 lg:space-y-6">
        {PAGES.map(({ file, className, text }, index) => {
          const used = text.flatMap((part) =>
            typeof part !== "string" && sources.includes(part.id)
              ? part.id
              : [],
          )[0];
          return (
            <figure
              key={file}
              onPointerEnter={() => setActive(used ?? null)}
              onPointerLeave={() => setActive(null)}
              className={cn(
                "page land p-5 text-foreground shadow-lifted transition-[opacity,scale] duration-300 ease-out sm:p-6",
                className,
                !used && "opacity-55",
                used && active === used && "scale-[1.025]",
              )}
              style={delay(120 + index * 140)}
            >
              <figcaption className="mb-2 text-sm font-semibold text-muted-foreground">
                {file}
              </figcaption>
              <blockquote className="font-serif text-[0.9375rem] leading-relaxed">
                {text.map((part) => {
                  if (typeof part === "string") return part;
                  const position = sources.indexOf(part.id) + 1;
                  if (!position) return part.text;
                  return (
                    <mark
                      key={`${selected}-${part.id}`}
                      data-mark={part.id}
                      className="mark mark-sweep"
                      style={{
                        ...markerStyle(position),
                        ...delay(start + (position - 1) * STEP),
                      }}
                    >
                      {part.text}
                    </mark>
                  );
                })}
              </blockquote>
            </figure>
          );
        })}
      </div>

      <svg
        key={selected}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden size-full overflow-visible lg:block"
      >
        {threads.map((path, index) => (
          <g
            // biome-ignore lint/suspicious/noArrayIndexKey: redrawn in place when the layout changes
            key={index}
            className="transition-opacity duration-200"
            style={{
              ...markerStyle(index + 1),
              stroke: "var(--marker)",
              opacity: dim(sources[index]) ? 0.2 : 1,
            }}
          >
            <path
              d={path}
              pathLength={1}
              className="thread"
              style={delay(threadStart + index * STEP + 150)}
            />
            {/* Light on its way from the passage to the answer */}
            <path
              d={path}
              pathLength={1}
              className="bead [animation-direction:reverse]"
              style={delay(threadStart + index * STEP + 1000)}
            />
          </g>
        ))}
      </svg>
    </div>
  );
}
