import assert from "node:assert/strict";
import { test } from "node:test";
import { entityIdFor, parseJsonObject } from "./entities";

test("spelling variants of one name share an entity", () => {
  assert.equal(entityIdFor("Next.js"), entityIdFor(" next js "));
  assert.equal(entityIdFor("Heizen, Inc."), entityIdFor("heizen inc"));
});

test("different names stay separate", () => {
  assert.notEqual(entityIdFor("C++"), entityIdFor("C#"));
  assert.notEqual(entityIdFor("C"), entityIdFor("C++"));
  assert.notEqual(entityIdFor("東京"), entityIdFor("大阪"));
});

test("invalid JSON errors do not quote the text, since they are logged", () => {
  assert.deepEqual(parseJsonObject('```json\n{"a": 1}\n```'), { a: 1 });
  for (const content of ['{"name": Osric}', "Osric", '{"name": "Osric"']) {
    assert.throws(
      () => parseJsonObject(content),
      (error: Error) => !error.message.includes("Osric"),
    );
  }
});
