"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

type Point = [x: number, y: number];

// The "tall" layout keeps the words readable on a phone
const SIZE = { wide: [720, 440], tall: [380, 470] };
type Layout = keyof typeof SIZE;

const FILES: Array<{ label: string } & Record<Layout, Point>> = [
  { label: "festival-handbook", wide: [90, 70], tall: [84, 110] },
  { label: "supplier-review", wide: [90, 370], tall: [84, 410] },
  { label: "ferry-operations-report", wide: [630, 70], tall: [290, 110] },
  { label: "calder-bridge-profile", wide: [630, 370], tall: [290, 410] },
];

// Names the sample documents share, in the colours of the real graph. Every
// link (by position in FILES) is one the files really have.
const NAMES: Array<
  { label: string; color: number; files: number[] } & Record<Layout, Point>
> = [
  {
    label: "Brightwater Paper",
    color: 2,
    files: [0, 1],
    wide: [90, 222],
    tall: [86, 262],
  },
  {
    label: "Harbor Lantern Festival",
    color: 5,
    files: [0, 2],
    wide: [360, 70],
    tall: [187, 24],
  },
  {
    label: "Pellworth",
    color: 3,
    files: [0, 2, 3],
    wide: [360, 185],
    tall: [187, 190],
  },
  {
    label: "Calder Bridge",
    color: 3,
    files: [1, 2, 3],
    wide: [630, 222],
    tall: [300, 262],
  },
];

interface ConnectionsProps {
  layout: Layout;
  className?: string;
}

export function Connections({ layout, className }: ConnectionsProps) {
  const ref = useRef<SVGSVGElement>(null);
  const [seen, setSeen] = useState(false);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        observer.disconnect();
      },
      { threshold: 0.35 },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  const activeFiles = NAMES.find(({ label }) => label === active)?.files;

  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${SIZE[layout].join(" ")}`}
      role="img"
      aria-label="Four files joined by the names they share: Brightwater Paper, Harbor Lantern Festival, Pellworth and Calder Bridge"
      className={cn("w-full", className)}
    >
      {NAMES.map((name, index) =>
        name.files.map((file) => (
          <path
            key={`${name.label}-${file}`}
            d={`M${name[layout].join(" ")}L${FILES[file][layout].join(" ")}`}
            pathLength={1}
            className={cn(
              "stroke-foreground transition-opacity duration-200",
              seen ? "thread" : "opacity-0",
            )}
            style={{
              strokeWidth: 1.5,
              animationDelay: `${index * 180}ms`,
              opacity: active && active !== name.label ? 0.12 : undefined,
            }}
          />
        )),
      )}

      {FILES.map(({ label, [layout]: [x, y] }, file) => (
        <g
          key={label}
          className="transition-opacity duration-200"
          style={{ opacity: activeFiles?.includes(file) === false ? 0.3 : 1 }}
        >
          <path
            d={`M${x - 20} ${y - 26}h28l12 12v40h-40Z`}
            className="fill-white stroke-foreground"
            strokeWidth="1.5"
          />
          <path
            d={`M${x - 12} ${y - 4}h24M${x - 12} ${y + 5}h24M${x - 12} ${y + 14}h15`}
            className="stroke-input"
            strokeWidth="2.5"
          />
          <text
            x={x}
            y={y < 200 ? y - 38 : y + 46}
            textAnchor="middle"
            paintOrder="stroke"
            strokeWidth="8"
            className="fill-foreground stroke-white text-[15px] font-semibold"
          >
            {label}
          </text>
        </g>
      ))}

      {NAMES.map(({ label, color, [layout]: [x, y] }) => {
        const width = label.length * 8.4 + 28;
        return (
          <g
            key={label}
            onPointerEnter={() => setActive(label)}
            onPointerLeave={() => setActive(null)}
          >
            <rect
              x={x - width / 2}
              y={y - 17}
              width={width}
              height="34"
              rx="17"
              fill={`var(--color-marker-${color})`}
              className="stroke-foreground"
              strokeWidth="1.5"
            />
            <text
              x={x}
              y={y + 5}
              textAnchor="middle"
              className="fill-foreground text-[15px] font-semibold"
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
