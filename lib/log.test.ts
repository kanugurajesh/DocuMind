import assert from "node:assert/strict";
import { test } from "node:test";
import { describeError, logError, logInfo } from "./log";

const SECRET = "text of a document";

function setMode(value: string) {
  Object.assign(process.env, { NODE_ENV: value });
}

test("production logs are one JSON object per line", (context) => {
  const before = process.env.NODE_ENV ?? "test";
  context.after(() => setMode(before));
  setMode("production");
  const info = context.mock.method(console, "log", () => {});
  const error = context.mock.method(console, "error", () => {});

  logInfo("Inserted vectors", { count: 3 });
  const entry = JSON.parse(String(info.mock.calls[0].arguments[0]));
  assert.ok(!Number.isNaN(Date.parse(entry.time)));
  assert.deepEqual(entry, {
    count: 3,
    level: "info",
    time: entry.time,
    message: "Inserted vectors",
  });

  logError("Search failed", new Error("Timed out"), { docId: "a" });
  const line = String(error.mock.calls[0].arguments[0]);
  assert.ok(!line.includes("\n"));
  const failure = JSON.parse(line);
  assert.equal(failure.level, "error");
  assert.equal(failure.docId, "a");
  assert.equal(failure.error.message, "Timed out");
  assert.match(failure.error.stack, /log\.test/);
});

test("what an error carries besides its message is left out", () => {
  const error = Object.assign(new Error("Bad request", { cause: SECRET }), {
    status: 400,
    code: "invalid",
    request: { body: SECRET },
    data: SECRET,
  });
  const described = describeError(error);
  assert.equal(described.status, 400);
  assert.equal(described.code, "invalid");
  assert.ok(!JSON.stringify(described).includes(SECRET));
});

test("a JSON error doesn't quote the text", () => {
  try {
    JSON.parse(SECRET);
    assert.fail("should not parse");
  } catch (error) {
    const wrapped = new Error("Failed to read", { cause: error });
    assert.ok(!JSON.stringify(describeError(wrapped)).includes("text of"));
  }
});

test("an error that causes itself ends", () => {
  const error = new Error("Loop");
  error.cause = error;
  assert.equal(describeError(error).cause?.message, "Loop");
});
