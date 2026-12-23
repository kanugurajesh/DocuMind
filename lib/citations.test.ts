import assert from "node:assert/strict";
import { test } from "node:test";
import { linkCitations } from "./citations";

const cited = (text: string, count = 12) => linkCitations(text, count).cited;

test("every way of writing a citation is recognised", () => {
  assert.deepEqual(cited("a [Source 8] b [Source 3]"), [3, 8]);
  assert.deepEqual(cited("[Source 3, 8]"), [3, 8]);
  assert.deepEqual(cited("[Source 3, Source 8]"), [3, 8]);
  assert.deepEqual(cited("[Sources 1, 3, and 8]"), [1, 3, 8]);
  assert.deepEqual(cited("[Sources 1-3]"), [1, 2, 3]);
});

test("numbers in a file name are not citations", () => {
  assert.deepEqual(cited("[Source 3 - plan 7, 2024.txt]"), [3]);
  assert.deepEqual(cited("[Source 1 - a.txt, Source 2 - b.txt]"), [1, 2]);
});

test("citations become links", () => {
  assert.equal(
    linkCitations("It cost 14 million [Source 8].", 12).markdown,
    "It cost 14 million [Source 8](#source-8).",
  );
});

test("a citation of a source that doesn't exist stays as text", () => {
  assert.deepEqual(linkCitations("x [Source 99] [note]", 12), {
    markdown: "x [Source 99] [note]",
    cited: [],
  });
});
