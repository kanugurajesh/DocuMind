import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { linkCitations } from "./citations";
import { citingText, markPassage } from "./passage";

const profile = readFileSync(
  "public/examples/calder-bridge-profile.txt",
  "utf8",
);
const review = readFileSync("public/examples/supplier-review.txt", "utf8");
const marked = (passage: string, claim: string) =>
  markPassage(passage, claim)
    .filter((part) => part.marked)
    .map((part) => part.text.trim());

test("marks the sentence that holds the answer", () => {
  assert.deepEqual(
    marked(
      profile,
      "The flood barrier was completed in 2023 at a cost of 14 million euros.",
    ),
    [
      "A flood barrier upstream of the old bridge was completed in 2023 at a cost of 14 million euros, and the town has not flooded since.",
    ],
  );
  const kits = marked(
    review,
    "Brightwater Paper works from a converted mill in Calder Bridge.",
  );
  assert.ok(kits.some((text) => text.includes("converted mill")));
  assert.ok(kits.length <= 2);
});

test("keeps the passage word for word", () => {
  const parts = markPassage(profile, "The flood barrier cost 14 million euros");
  assert.equal(parts.map((part) => part.text).join(""), profile);
});

test("marks nothing when nothing fits", () => {
  assert.deepEqual(marked(profile, "Ulaanbaatar is the capital"), []);
  assert.deepEqual(marked(profile, "It was the one"), []); // only common words
  assert.deepEqual(marked(profile, ""), []);
  assert.deepEqual(markPassage("", "anything"), []);
});

test("takes the lines that cite a source, without the links", () => {
  const { markdown } = linkCitations(
    "The mayor is Tomas Leclair [Source 1].\nThe barrier cost 14 million [Source 2].",
    2,
  );
  const claim = citingText(markdown, 2);
  assert.match(claim, /barrier cost 14 million/);
  assert.doesNotMatch(claim, /Leclair|#source/);
});
