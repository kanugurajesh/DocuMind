import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { before, test } from "node:test";
import JSZip from "jszip";
import { getContentError } from "./upload-content";

const PDF = "application/pdf";
const TXT = "text/plain";
const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const MB = 1024 * 1024;

function zip(...files: Array<[name: string, content: string | Buffer]>) {
  const archive = new JSZip();
  for (const [name, content] of files) archive.file(name, content);
  return archive.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
const types: [string, string] = ["[Content_Types].xml", "<Types/>"];
let docx: Buffer;
before(async () => {
  docx = await zip(types, ["word/document.xml", "<w:document/>"]);
});
const pdf = Buffer.from("%PDF-1.7\n...");
const exe = Buffer.from("MZ\x90\x00\x03\x00");

test("files that match their type are accepted", async () => {
  assert.equal(await getContentError(PDF, pdf), null);
  assert.equal(
    await getContentError(PDF, Buffer.from("\uFEFF\n%PDF-1.4")),
    null,
  );
  assert.equal(await getContentError(DOCX, docx), null);
  assert.equal(await getContentError(TXT, Buffer.from("Zażółć 你好")), null);
  assert.equal(await getContentError(TXT, Buffer.from("")), null);
});

test("files that don't match their type are refused", async () => {
  for (const type of [PDF, DOCX, TXT]) {
    assert.ok(await getContentError(type, exe), type);
  }
  assert.ok(await getContentError(PDF, docx));
  assert.ok(await getContentError(DOCX, pdf));
  // Another kind of ZIP archive, such as a spreadsheet
  assert.ok(
    await getContentError(DOCX, await zip(types, ["xl/workbook.xml", "<x/>"])),
  );
  assert.ok(await getContentError("image/png", pdf));
});

test("a Word document that unpacks to far more than its size is refused", async () => {
  const bomb = await zip(types, ["word/document.xml", Buffer.alloc(40 * MB)]);
  assert.ok(bomb.length < MB);
  assert.match((await getContentError(DOCX, bomb)) ?? "", /too large/);

  // The size it states is not believed
  const stated = Buffer.alloc(4);
  stated.writeUInt32LE(40 * MB);
  const lie = Buffer.alloc(4);
  lie.writeUInt32LE(1000);
  const lying = Buffer.from(bomb);
  while (lying.includes(stated)) lie.copy(lying, lying.indexOf(stated));
  assert.ok(!lying.equals(bomb));
  assert.match((await getContentError(DOCX, lying)) ?? "", /too large/);

  // Many files that are each within the limit
  const parts = Array.from({ length: 6 }, (_, i): [string, Buffer] => [
    `word/${i}.xml`,
    Buffer.alloc(2 * MB),
  ]);
  const many = await zip(types, ...parts);
  assert.match((await getContentError(DOCX, many)) ?? "", /too large/);
  assert.equal(
    await getContentError(DOCX, await zip(types, ...parts.slice(0, 4))),
    null,
  );
});

test("a damaged Word document is refused", async () => {
  const cut = docx.subarray(0, docx.length - 30);
  assert.match((await getContentError(DOCX, cut)) ?? "", /valid Word/);
});

test("UTF-16 text is refused with a way to fix it", async () => {
  assert.match(
    (await getContentError(TXT, Buffer.from("\uFEFFHello", "utf16le"))) ?? "",
    /UTF-8/,
  );
});

test("the sample documents are accepted", async () => {
  const typeOf: Record<string, string> = { pdf: PDF, docx: DOCX, txt: TXT };
  const folder = "public/examples";
  const samples = readdirSync(folder).filter(
    (name) => typeOf[name.split(".").at(-1) ?? ""],
  );
  assert.ok(samples.length > 0);
  for (const name of samples) {
    const type = typeOf[name.split(".").at(-1) ?? ""];
    assert.equal(
      await getContentError(type, readFileSync(`${folder}/${name}`)),
      null,
      name,
    );
  }
});
