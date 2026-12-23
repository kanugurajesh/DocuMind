import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkText, groupChunks } from "./processing";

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
