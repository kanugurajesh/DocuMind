import assert from "node:assert/strict";
import { before, beforeEach, mock, test } from "node:test";

// The real route and checks, with stand-ins for the four stores
let failing: string | null; // the store that is down
let hanging: string | null; // the store that never answers
let checks: number;

const answer = async (name: string) => {
  checks++;
  if (failing === name) throw new Error(`secret-host refused ${name}`);
  if (hanging === name) await new Promise(() => {});
};

let GET: () => Promise<Response>;

before(async () => {
  const modules: Record<string, Record<string, unknown>> = {
    "@/lib/db/mongodb": {
      ensureIndexes: async () => {},
      connectToDatabase: async () => ({
        db: { command: () => answer("mongodb") },
      }),
    },
    "@/lib/db/qdrant": {
      initializeQdrantCollection: async () => {},
      getQdrantClient: () => ({ getCollections: () => answer("qdrant") }),
    },
    "@/lib/db/neo4j": {
      initializeNeo4jConstraints: async () => {},
      getSession: () => ({
        run: () => answer("neo4j"),
        close: async () => {},
      }),
    },
    "@/lib/storage/s3": {
      initializeBucket: async () => {},
      getBucketName: () => "bucket",
      getS3Client: () => ({ send: () => answer("storage") }),
    },
  };
  for (const [name, namedExports] of Object.entries(modules)) {
    mock.module(name, { namedExports });
  }
  GET = (await import("@/app/api/health/route")).GET;
});

let now = 0;
beforeEach((context) => {
  now += 60_000; // past the time a result is reused for
  if ("mock" in context) {
    context.mock.timers.enable({ apis: ["Date", "setTimeout"], now });
  }
  failing = null;
  hanging = null;
  checks = 0;
});

test("it answers ok when every store does", async () => {
  const response = await GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
  assert.equal(checks, 4);
});

for (const name of ["mongodb", "qdrant", "neo4j", "storage"]) {
  test(`it answers 503 without the reason when ${name} is down`, async () => {
    failing = name;
    const response = await GET();
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { status: "error" });
  });
}

test("a store that never answers counts as down", async (context) => {
  hanging = "neo4j";
  const response = GET();
  await new Promise((resolve) => setImmediate(resolve));
  context.mock.timers.tick(3000);
  assert.equal((await response).status, 503);
});

test("many calls at once cause one check", async (context) => {
  await Promise.all(Array.from({ length: 20 }, () => GET()));
  await GET();
  assert.equal(checks, 4);

  context.mock.timers.tick(10_001);
  await GET();
  assert.equal(checks, 8);
});
