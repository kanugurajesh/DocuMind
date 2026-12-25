"use client";

import { useRef, useState } from "react";
import { gsap, useMotion } from "@/lib/motion";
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
  const [active, setActive] = useState<string | null>(null);

  useMotion(() => {
    const svg = ref.current;
    if (!svg) return;
    const parts = (name: string) => [
      ...svg.querySelectorAll<SVGElement>(`[data-part="${name}"]`),
    ];
    const links = parts("link");

    // Files, then links, then the names they meet at, as the page is scrolled
    gsap
      .timeline({
        scrollTrigger: {
          trigger: svg,
          start: "top 80%",
          end: "bottom 75%",
          scrub: 0.8,
        },
      })
      .from(parts("file"), {
        y: -70,
        rotation: -18,
        opacity: 0,
        transformOrigin: "50% 50%",
        duration: 1,
        ease: "power3.out",
        stagger: 0.15,
      })
      .fromTo(
        links,
        { strokeDasharray: 1, strokeDashoffset: 1 },
        { strokeDashoffset: 0, duration: 1.2, stagger: 0.12, ease: "none" },
        0.6,
      )
      .from(
        parts("name"),
        {
          scale: 0,
          transformOrigin: "50% 50%",
          duration: 0.8,
          ease: "back.out(1.8)",
          stagger: 0.2,
        },
        0.9,
      )
      .fromTo(
        parts("bead"),
        { visibility: "hidden" },
        { visibility: "visible", duration: 0.01 },
      );

    // The names sway a little, and their links with them
    const names = parts("sway");
    const sway = () => {
      const time = gsap.ticker.time;
      const offset = NAMES.map((_, index) => [
        Math.sin(time * 0.7 + index * 1.9) * 5,
        Math.cos(time * 0.55 + index * 2.6) * 5,
      ]);
      names.forEach((name, index) => {
        name.setAttribute("transform", `translate(${offset[index].join(" ")})`);
      });
      for (const path of [...links, ...parts("bead")]) {
        const { name, file } = path.dataset;
        const [dx, dy] = offset[Number(name)];
        const [x, y] = NAMES[Number(name)][layout];
        path.setAttribute(
          "d",
          `M${FILES[Number(file)][layout].join(" ")}L${x + dx} ${y + dy}`,
        );
      }
    };
    const observer = new IntersectionObserver(([entry]) => {
      gsap.ticker.remove(sway);
      if (entry.isIntersecting) gsap.ticker.add(sway);
    });
    observer.observe(svg);
    return () => {
      observer.disconnect();
      gsap.ticker.remove(sway);
    };
  }, [layout]);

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
        name.files.map((file, position) => {
          const link = {
            d: `M${FILES[file][layout].join(" ")}L${name[layout].join(" ")}`,
            pathLength: 1,
            "data-name": index,
            "data-file": file,
          };
          return (
            <g
              key={`${name.label}-${file}`}
              className="transition-opacity duration-200"
              style={{ opacity: active && active !== name.label ? 0.12 : 1 }}
            >
              <path
                {...link}
                data-part="link"
                className="stroke-foreground"
                strokeWidth={active === name.label ? 2.5 : 1.5}
              />
              <path
                {...link}
                data-part="bead"
                className="bead"
                style={{
                  stroke: `var(--color-marker-${name.color})`,
                  animationDelay: `${index * 0.7 + position * 0.35}s`,
                }}
              />
            </g>
          );
        }),
      )}

      {FILES.map(({ label, [layout]: [x, y] }, file) => (
        <g
          key={label}
          className="transition-opacity duration-200"
          style={{ opacity: activeFiles?.includes(file) === false ? 0.3 : 1 }}
        >
          <g data-part="file">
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
          </g>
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
            data-part="sway"
          >
            <g data-part="name">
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
          </g>
        );
      })}
    </svg>
  );
}
