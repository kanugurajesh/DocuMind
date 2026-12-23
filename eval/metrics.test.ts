import assert from "node:assert/strict";
import { test } from "node:test";
import { isAbstention } from "../lib/ai/abstention";
import {
  citedSources,
  containsAnswer,
  firstRelevantRank,
  meanReciprocalRank,
  percentile,
  recallAt,
  signTest,
} from "./metrics";

test("containsAnswer ignores case, punctuation and articles", () => {
  assert.ok(containsAnswer("It was the Treaty of Paris.", ["treaty of paris"]));
  assert.ok(containsAnswer("in 1,000 homes", ["1,000"]));
});

test("containsAnswer matches whole words only", () => {
  assert.ok(!containsAnswer("founded in 19045", ["1904"]));
  assert.ok(!containsAnswer("anything", []));
  assert.ok(!containsAnswer("anything", ["the"]));
});

test("a chunk must overlap the gold paragraph and keep the answer", () => {
  const gold = { docId: "d1", answers: ["1904"], start: 100, end: 200 };
  const chunk = (docId: string, start: number, text: string) => ({
    docId,
    text,
    startPosition: start,
    endPosition: start + 50,
  });
  const ranked = [
    chunk("d2", 120, "opened in 1904"), // other document
    chunk("d1", 400, "opened in 1904"), // other paragraph
    chunk("d1", 120, "opened in"), // answer cut off
    chunk("d1", 160, "opened in 1904"),
  ];
  assert.equal(firstRelevantRank(ranked, gold), 4);
  assert.equal(firstRelevantRank(ranked.slice(0, 3), gold), null);
});

test("recall and MRR count misses as zero", () => {
  assert.equal(recallAt([1, 3, null, 6], 5), 0.5);
  assert.equal(meanReciprocalRank([1, 2, null, 4]), 1.75 / 4);
});

test("citedSources reads the citation styles models use", () => {
  assert.deepEqual(citedSources("According to [Source 2], x [Source 2]."), [2]);
  assert.deepEqual(citedSources("x [Source 3 - Report 2024.txt]"), [3]);
  assert.deepEqual(citedSources("x [Sources 1, 3 and 4]"), [1, 3, 4]);
  assert.deepEqual(citedSources("x [Source 1, Source 5]"), [1, 5]);
  assert.deepEqual(citedSources("According to Source 2, in 1904"), [2]);
  assert.deepEqual(citedSources("no citation"), []);
});

test("isAbstention separates refusals from answers", () => {
  assert.ok(isAbstention("The context does not contain enough information."));
  assert.ok(isAbstention("The documents don’t explicitly mention this."));
  assert.ok(isAbstention("The date is not specified in the sources."));
  assert.ok(!isAbstention("The bridge opened in 1904 [Source 1]."));
});

test("percentile uses the nearest rank", () => {
  assert.equal(percentile([4, 1, 3, 2], 0.5), 2);
  assert.equal(percentile([4, 1, 3, 2], 0.95), 4);
});

test("signTest gives exact two-sided p-values", () => {
  assert.equal(signTest(0, 0), 1);
  assert.equal(signTest(5, 5), 1);
  assert.equal(signTest(6, 0), 2 / 64);
  assert.equal(signTest(1, 9), signTest(9, 1));
  assert.ok(Math.abs(signTest(9, 1) - 22 / 1024) < 1e-12);
});
