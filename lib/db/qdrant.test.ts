import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { deleteUserVectors, deleteVectorsByDocId } from "./qdrant";

// A stand-in for Qdrant: each test sets how it answers
let respond: (path: string) => { status: number; body: unknown };
let requests: Array<{ path: string; body: string }> = [];

const server = createServer((req, res) => {
  let body = "";
  req.on("data", (data) => {
    body += data;
  });
  req.on("end", () => {
    const path = req.url ?? "";
    requests.push({ path, body });
    const answer = respond(path);
    res.writeHead(answer.status, { "content-type": "application/json" });
    res.end(JSON.stringify(answer.body));
  });
});

const ok = (result: unknown) => ({
  status: 200,
  body: { status: "ok", time: 0, result },
});
const notFound = { status: 404, body: { status: { error: "Not found" } } };

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.QDRANT_MODE = "cloud";
  process.env.QDRANT_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  requests = [];
});
after(() => server.close());

test("deleting waits for Qdrant and only matches the user's document", async () => {
  respond = () => ok({ status: "completed", operation_id: 1 });
  await deleteVectorsByDocId("doc-1", "user-1");

  const request = requests.find(({ path }) => path.includes("/points/delete"));
  assert.ok(request);
  assert.match(request.path, /wait=true/);
  assert.deepEqual(JSON.parse(request.body).filter.must, [
    { key: "docId", match: { value: "doc-1" } },
    { key: "userId", match: { value: "user-1" } },
  ]);
});

test("deleting an account's vectors only matches that user", async () => {
  respond = () => ok({ status: "completed", operation_id: 1 });
  await deleteUserVectors("user-1");

  const request = requests.find(({ path }) => path.includes("/points/delete"));
  assert.ok(request);
  assert.match(request.path, /wait=true/);
  assert.deepEqual(JSON.parse(request.body).filter.must, [
    { key: "userId", match: { value: "user-1" } },
  ]);
});

test("deleting succeeds when nothing was ever stored", async () => {
  respond = (path) =>
    path.includes("/exists") ? ok({ exists: false }) : notFound;
  await deleteVectorsByDocId("doc-1", "user-1");
});

test("deleting fails on a 404 that is not about the collection", async () => {
  respond = () => notFound;
  await assert.rejects(deleteVectorsByDocId("doc-1", "user-1"));
});

test("deleting fails when Qdrant returns an error", async () => {
  respond = () => ({ status: 500, body: { status: { error: "Broken" } } });
  await assert.rejects(deleteVectorsByDocId("doc-1", "user-1"));
});

test("deleting fails when Qdrant is unreachable", async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await assert.rejects(deleteVectorsByDocId("doc-1", "user-1"));
});
