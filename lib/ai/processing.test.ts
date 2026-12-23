import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkText, extractTextFromPDF, groupChunks } from "./processing";

const words = (count: number) =>
  Array.from({ length: count }, (_, i) => `w${i}`).join(" ");

test("chunkText covers the whole text with overlap", () => {
  const chunks = chunkText(words(400), 150, 50);
  assert.deepEqual(
    chunks.map((chunk) => chunk.text.split(" ")[0]),
    ["w0", "w100", "w200", "w300"],
  );
  assert.ok(chunks[3].text.endsWith("w399"));
});

test("chunk positions match the source text", () => {
  const text = words(400);
  for (const chunk of chunkText(text, 150, 50)) {
    assert.equal(
      text.slice(chunk.startPosition, chunk.endPosition),
      chunk.text,
    );
  }
});

test("groupChunks keeps order and stays within the limit", () => {
  const chunks = chunkText(words(1000), 150, 50);
  const groups = groupChunks(chunks, 600);
  assert.deepEqual(groups.flat(), chunks);
  assert.deepEqual(
    groups.map((group) => group.length),
    [4, 4, 2],
  );
});

test("groupChunks leaves large chunks on their own", () => {
  const chunks = chunkText(words(1200), 500, 50);
  assert.equal(groupChunks(chunks, 600).length, chunks.length);
  assert.deepEqual(groupChunks([], 600), []);
});

// A PDF with one line of text per page, built by hand to avoid a binary fixture
function makePdf(pages: string[], title: string): Buffer {
  const pageId = (i: number) => 4 + i * 2;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...pages.flatMap((text, i) => {
      const content = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${pageId(i) + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      ];
    }),
    `<< /Title (${title}) >>`,
  ];

  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, "0");
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${offset} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\n`;
  return Buffer.from(`${body}startxref\n${xref}\n%%EOF`, "latin1");
}

test("extractTextFromPDF reads every page and the details", async () => {
  const pdf = makePdf(["First page", "Second page"], "Report");
  assert.deepEqual(await extractTextFromPDF(pdf), {
    text: "First page\n\nSecond page",
    metadata: {
      pageCount: 2,
      wordCount: 4,
      title: "Report",
      author: undefined,
      subject: undefined,
    },
  });
});

test("extractTextFromPDF rejects a file that is not a PDF", async () => {
  await assert.rejects(
    extractTextFromPDF(Buffer.from("not a pdf")),
    /Failed to extract text from PDF/,
  );
});
