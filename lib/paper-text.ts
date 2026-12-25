import { SAMPLE_FILES } from "@/lib/sample-documents";

// Prints the sample documents on one picture, for the pages of the 3D scene.
// Its channels are read by the shader in lib/paper-scene.ts:
//   red    ink
//   green  how far along the marked text a point is, times blue
//   blue   text to go over with a highlighter

const WIDTH = 768;
const HEIGHT = 1086; // A4
const MARGIN = 84;
const LINE = 41;

// Sentences of public/examples, word for word
const MARKED = [
  "A flood barrier upstream of the old bridge was completed in 2023 at a cost of 14 million euros",
  "Marta Oliveira has coordinated the volunteer programme since 2016.",
  "All lantern kits are supplied by Brightwater Paper.",
  "it operates from a converted mill in Calder Bridge",
];

export const PAGES = SAMPLE_FILES.length; // printed two by two

interface Fonts {
  heading: string;
  body: string;
}

export async function printPages(fonts: Fonts): Promise<HTMLCanvasElement> {
  const heading = `700 38px ${fonts.heading}`;
  const body = `400 25px ${fonts.body}`;
  const [texts] = await Promise.all([
    Promise.all(
      SAMPLE_FILES.map(async (name) => {
        const response = await fetch(`/examples/${name}`);
        if (!response.ok) throw new Error(`Could not load ${name}`);
        return response.text();
      }),
    ),
    document.fonts.load(heading),
    document.fonts.load(body),
  ]);

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * 2;
  canvas.height = HEIGHT * 2;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D canvas");
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.globalCompositeOperation = "lighter"; // keeps the channels apart

  texts.forEach((text, page) => {
    context.save();
    context.translate((page % 2) * WIDTH, Math.floor(page / 2) * HEIGHT);
    printPage(context, text, heading, body);
    context.restore();
  });
  return canvas;
}

function printPage(
  context: CanvasRenderingContext2D,
  text: string,
  heading: string,
  body: string,
) {
  const [title, ...paragraphs] = text.trim().split(/\r?\n\s*\r?\n/);
  let y = MARGIN + 30;

  context.fillStyle = "#f00";
  context.font = heading;
  for (const line of wrap(context, title)) {
    context.fillText(line.text, MARGIN, y);
    y += 48;
  }
  y += 24;

  context.font = body;
  const strokes: Array<{ x: number; y: number; width: number }> = [];
  // Paragraphs with something to mark come first, so that it shows
  const marks = (paragraph: string) =>
    MARKED.some((sentence) => paragraph.includes(sentence));
  const [first, ...rest] = paragraphs;
  const ordered = [
    first,
    ...rest.filter(marks),
    ...rest.filter((paragraph) => !marks(paragraph)),
  ];

  for (const paragraph of ordered) {
    const clean = paragraph.replace(/\s+/g, " ").trim();
    for (const line of wrap(context, clean)) {
      if (y > HEIGHT - MARGIN) break;
      context.fillStyle = "#f00";
      context.fillText(line.text, MARGIN, y);
      for (const sentence of MARKED) {
        const at = clean.indexOf(sentence);
        if (at < 0) continue;
        const from = Math.max(at, line.start) - line.start;
        const to = Math.min(
          at + sentence.length - line.start,
          line.text.length,
        );
        if (to <= from) continue;
        const width = (count: number) =>
          context.measureText(line.text.slice(0, count)).width;
        strokes.push({
          x: MARGIN + width(from) - 4,
          y: y - 26,
          width: width(to) - width(from) + 8,
        });
      }
      y += LINE;
    }
    y += 20;
  }

  const total = strokes.reduce((sum, { width }) => sum + width, 0);
  let done = 0;
  for (const stroke of strokes) {
    const gradient = context.createLinearGradient(
      stroke.x,
      0,
      stroke.x + stroke.width,
      0,
    );
    const at = (length: number) =>
      `rgb(0 ${Math.round((length / total) * 255)} 255)`;
    gradient.addColorStop(0, at(done));
    done += stroke.width;
    gradient.addColorStop(1, at(done));
    context.fillStyle = gradient;
    context.fillRect(stroke.x, stroke.y, stroke.width, 36);
  }
}

function wrap(context: CanvasRenderingContext2D, text: string) {
  const lines: Array<{ text: string; start: number }> = [];
  let line = "";
  let start = 0;
  for (const word of text.split(" ")) {
    const longer = line ? `${line} ${word}` : word;
    if (line && context.measureText(longer).width > WIDTH - 2 * MARGIN) {
      lines.push({ text: line, start });
      start += line.length + 1;
      line = word;
    } else {
      line = longer;
    }
  }
  lines.push({ text: line, start });
  return lines;
}
