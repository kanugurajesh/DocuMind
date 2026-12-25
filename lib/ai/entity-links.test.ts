import assert from "node:assert/strict";
import { test } from "node:test";
import {
  containsName,
  type EntityLink,
  findClusterLinks,
  findResolutionLinks,
  MAX_LINKS,
} from "./entity-links";

const named = (category: string, ...names: string[]) =>
  names.map((name) => ({ id: name, name, category }));
const show = (links: EntityLink[]) =>
  links
    .map(
      ({ sourceId, type, targetId, similarity }) =>
        `${sourceId} ${type} ${targetId} ${similarity.toFixed(2)}`,
    )
    .sort();
const cluster = (category: string, ...names: string[]) =>
  show(findClusterLinks(named(category, ...names), category));

test("names are only contained as whole words", () => {
  assert.ok(containsName("Fresno", "Southwest Fresno"));
  assert.ok(containsName("Acme, Inc.", "Acme Inc"));
  assert.ok(!containsName("US", "Houston"));
  assert.ok(!containsName("Ada King", "Ada Byron King"));
  assert.ok(!containsName("...", "Houston"));
});

test("a shorter form of a person's or company's name is linked", () => {
  assert.deepEqual(cluster("PERSON", "Ralph Woodward", "Woodward", "Ada"), [
    "Ralph Woodward SIMILAR_TO Woodward 0.75",
  ]);
  // Punctuation differs, so they have no word in common when split by spaces
  assert.deepEqual(cluster("ORGANIZATION", "Acme", "Acme, Inc."), [
    "Acme SIMILAR_TO Acme, Inc. 0.75",
  ]);
  // Other categories need more than a third of the words in common
  assert.deepEqual(cluster("DATE", "2024", "March 5, 2024", "May 2024"), [
    "2024 SIMILAR_TO May 2024 0.50",
  ]);
});

test("places are linked to the places inside them", () => {
  assert.deepEqual(cluster("LOCATION", "Fresno", "Houston", "West Fresno"), [
    "Fresno GEOGRAPHIC_CONTAINMENT West Fresno 0.70",
    "Fresno SIMILAR_TO West Fresno 0.50",
  ]);
});

test("a shared job or industry is linked once, however many words match", () => {
  assert.deepEqual(cluster("ORGANIZATION", "Zed Technology", "Biotechnology"), [
    "Zed Technology INDUSTRY_SIMILARITY Biotechnology 0.50",
  ]);
  assert.deepEqual(cluster("PERSON", "CEO Ada", "CEO Bo"), [
    "CEO Ada PROFESSIONAL_SIMILARITY CEO Bo 0.60",
  ]);
});

test("a document's entities are matched with the user's", () => {
  const existing = named(
    "PERSON",
    "Ada Byron King Lovelace",
    "Ada Byron King",
    "Ada Byron",
    "Ada",
    "Bo",
  );
  assert.deepEqual(show(findResolutionLinks([existing[1]], existing)), [
    "Ada Byron King SAME_AS Ada Byron King Lovelace 0.82",
    "Ada Byron King SIMILAR_TO Ada Byron 0.77",
  ]);
});

test("a large group of alike names gets a limited number of links", () => {
  const names = Array.from({ length: 5000 }, (_, i) => `University of T${i}`);
  const entities = named("ORGANIZATION", ...names);
  for (const links of [
    findClusterLinks(entities, "ORGANIZATION"),
    findResolutionLinks(entities.slice(0, 100), entities),
  ]) {
    const counts = new Map<string, number>();
    for (const { type, sourceId, targetId } of links) {
      for (const id of [sourceId, targetId]) {
        const key = `${type} ${id}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    assert.ok(links.length > 0);
    assert.equal(Math.max(...counts.values()), MAX_LINKS);
  }
});
