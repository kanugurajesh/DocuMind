import assert from "node:assert/strict";
import { test } from "node:test";
import { entityIdFor } from "./entities";

test("spelling variants of one name share an entity", () => {
  assert.equal(entityIdFor("Next.js"), entityIdFor(" next js "));
  assert.equal(entityIdFor("Heizen, Inc."), entityIdFor("heizen inc"));
});

test("different names stay separate", () => {
  assert.notEqual(entityIdFor("C++"), entityIdFor("C#"));
  assert.notEqual(entityIdFor("C"), entityIdFor("C++"));
  assert.notEqual(entityIdFor("東京"), entityIdFor("大阪"));
});
