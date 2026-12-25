import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { connectToDatabase } from "./mongodb";
import {
  checkVectorStore,
  deleteUserVectors,
  deleteVectorsByDocId,
  getDocumentChunks,
  getVectorOwners,
  initializeVectorStore,
  insertVectors,
  searchVectors,
} from "./vectors";

// Runs against the real search engine, in a database of its own. Needs
// `npm run docker:atlas`. Without it the tests are skipped, except in CI, where
// that is an error.
Object.assign(process.env, {
  VECTOR_STORE: "atlas",
  MONGODB_MODE: "local",
  MONGODB_LOCAL_URI:
    "mongodb://localhost:27018/?directConnection=true&serverSelectionTimeoutMS=3000",
  MONGODB_DB_NAME: `documind_test_${randomUUID()}`,
  EMBEDDING_DIMENSIONS: "3",
});

let running = false;

function check(name: string, run: () => Promise<void>) {
  test(name, async (context) => {
    if (running) return run();
    context.skip("Atlas Local isn't running");
  });
}

const point = (
  userId: string,
  docId: string,
  chunkIndex: number,
  vector: number[],
) => ({
  id: randomUUID(),
  vector,
  payload: { userId, docId, chunkIndex, text: `${docId} ${chunkIndex}` },
});

before(async () => {
  try {
    await connectToDatabase();
  } catch (error) {
    if (process.env.CI) throw error;
    return;
  }
  running = true;
  await assert.rejects(checkVectorStore(), /isn't ready/);
  await initializeVectorStore();
  await insertVectors([
    point("ann", "a", 1, [0, 2, 0]), // at a right angle to the question
    point("ann", "a", 0, [3, 0, 0]), // the same direction
    point("ann", "a", 2, [-1, 0, 0]), // the opposite direction
  ]);
  await insertVectors([point("ann", "b", 0, [3, 4, 0])]);
  await insertVectors([point("ben", "c", 0, [1, 0, 0])]);
});

after(async () => {
  if (!running) return;
  const { client, db } = await connectToDatabase();
  await db.dropDatabase();
  await client.close();
});

const found = async (...args: Parameters<typeof searchVectors>) =>
  (await searchVectors(...args)).map(({ payload, score }) => [
    payload?.text,
    Math.round(score * 1000) / 1000,
  ]);

check("scores are cosines, as in Qdrant, best first", async () => {
  assert.deepEqual(await found([1, 0, 0], "ann", 10, -1), [
    ["a 0", 1],
    ["b 0", 0.6],
    ["a 1", 0],
    ["a 2", -1],
  ]);
});

check("the lowest score, limit and documents are respected", async () => {
  assert.deepEqual(await found([1, 0, 0], "ann", 10, 0.2), [
    ["a 0", 1],
    ["b 0", 0.6],
  ]);
  assert.deepEqual(await found([1, 0, 0], "ann", 1, 0.2), [["a 0", 1]]);
  assert.deepEqual(await found([1, 0, 0], "ann", 10, 0.2, ["b", "c"]), [
    ["b 0", 0.6],
  ]);
});

check("a document's chunks come back in order with their vectors", async () => {
  const chunks = await getDocumentChunks("a", "ann");
  assert.deepEqual(
    chunks.map(({ text, vector }) => [text, vector]),
    [
      ["a 0", [3, 0, 0]],
      ["a 1", [0, 2, 0]],
      ["a 2", [-1, 0, 0]],
    ],
  );
  assert.deepEqual(await getDocumentChunks("a", "ben"), []);
});

check("setting up again keeps the data", async () => {
  await initializeVectorStore();
  await checkVectorStore();
  assert.equal((await getDocumentChunks("a", "ann")).length, 3);
});

check("another vector size is an error, not missing results", async () => {
  process.env.EMBEDDING_DIMENSIONS = "4";
  try {
    await assert.rejects(initializeVectorStore(), /3-dimension.* is 4/);
  } finally {
    process.env.EMBEDDING_DIMENSIONS = "3";
  }
});

check("deleting only removes what it should", async () => {
  const left = async () =>
    (await getVectorOwners())
      .map(({ userId, docId, vectors }) => `${userId} ${docId} ${vectors}`)
      .sort();

  await deleteVectorsByDocId("a", "ben"); // not Ben's document
  assert.deepEqual(await left(), ["ann a 3", "ann b 1", "ben c 1"]);
  await deleteVectorsByDocId("a", "ann");
  assert.deepEqual(await left(), ["ann b 1", "ben c 1"]);
  await deleteUserVectors("ann");
  assert.deepEqual(await left(), ["ben c 1"]);
  assert.deepEqual(await found([1, 0, 0], "ann", 10, -1), []);
});
