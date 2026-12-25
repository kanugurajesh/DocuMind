import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, mock, test } from "node:test";
import { DeleteBucketCommand } from "@aws-sdk/client-s3";
import { NextRequest } from "next/server";
import { recordUsage } from "./ai/usage";

// One user must never reach another's documents. Runs the real routes against
// the real local databases, because the filters are part of the queries. Only
// the session and the AI provider are replaced.
//
// Runs with Qdrant, and from access.atlas.test.ts with Atlas Vector Search.
//
// Needs `npm run docker:up`, and `npm run docker:atlas` for Atlas. Without the databases the tests are skipped, except
// in CI, where that is an error.

// Never the cloud services, whatever the environment says, and never the data
// of the local app: only Neo4j is shared, where the user IDs are new each time
const run = randomUUID();
const withAtlas = process.env.VECTOR_STORE === "atlas";
Object.assign(process.env, {
  MONGODB_MODE: "local",
  MONGODB_LOCAL_URI: withAtlas
    ? "mongodb://localhost:27018/?directConnection=true&serverSelectionTimeoutMS=3000"
    : "mongodb://localhost:27017/?serverSelectionTimeoutMS=3000",
  MONGODB_DB_NAME: `documind_test_${run}`,
  QDRANT_MODE: "local",
  QDRANT_COLLECTION: `documind_test_${run}`,
  EMBEDDING_DIMENSIONS: "3",
  NEO4J_MODE: "local",
  STORAGE_MODE: "local",
  STORAGE_LOCAL_BUCKET_NAME: `documind-test-${run}`,
  CHAT_PROVIDER: "ollama", // answers in one step, from the first search
});
process.env.NEO4J_LOCAL_PASSWORD ??= "documind_local_dev";

const ALICE = `alice-${run}`;
const BOB = `bob-${run}`;
const SECRET = "Bob's secret";

let userId: string | null;
let passages: string[]; // what the model was given to answer from

mock.module("@/lib/auth", {
  namedExports: {
    auth: async () => ({ userId }),
    deleteLogin: async () => {},
  },
});
mock.module("@/lib/ai/embeddings", {
  // Every text matches every question, so only the filters keep users apart
  namedExports: {
    generateQueryEmbedding: async () => {
      recordUsage("embedder", 5, 0);
      return [1, 0, 0];
    },
  },
});
mock.module("@/lib/ai/answer", {
  namedExports: {
    generateGroundedAnswer: async (
      _query: string,
      sources: Array<{ text: string }>,
    ) => {
      passages = sources.map(({ text }) => text);
      return { answer: "An answer" };
    },
  },
});
mock.module("workflow/api", {
  namedExports: {
    start: async () => assert.fail("Nothing may be processed"),
    getHookByToken: async () => ({}),
  },
});

// Loaded after the settings above
const load = async () => ({
  init: await import("./db/init"),
  usage: await import("./ai-usage"),
  mongodb: await import("./db/mongodb"),
  neo4j: await import("./db/neo4j"),
  qdrant: await import("./db/qdrant"),
  vectors: await import("./db/vectors"),
  s3: await import("./storage/s3"),
  documentsRoute: await import("@/app/api/documents/route"),
  documentRoute: await import("@/app/api/documents/[docId]/route"),
  download: await import("@/app/api/documents/[docId]/download/route"),
  reprocess: await import("@/app/api/documents/[docId]/reprocess/route"),
  search: await import("@/app/api/search/route"),
  chat: await import("@/app/api/chat/route"),
  graph: await import("@/app/api/graph/route"),
  cluster: await import("@/app/api/graph/cluster/route"),
  similarity: await import("@/app/api/graph/similarity/route"),
  topics: await import("@/app/api/graph/topics/route"),
  account: await import("@/app/api/account/route"),
});
let app: Awaited<ReturnType<typeof load>>;

const request = (path: string, method = "GET", body?: unknown) =>
  new NextRequest(`http://localhost:3000${path}`, {
    method,
    body: body ? JSON.stringify(body) : undefined,
  });
const params = (docId: string) => ({ params: Promise.resolve({ docId }) });

let running = false;

function check(name: string, run: () => Promise<void>) {
  test(name, async (context) => {
    if (running) return run();
    context.skip("the local databases aren't running");
  });
}

// Two documents each, sharing an entity name between the users
async function addDocuments(owner: string, text: string) {
  const documents = await app.mongodb.getDocumentsCollection();
  const docIds = [randomUUID(), randomUUID()];
  for (const docId of docIds) {
    const chunkId = randomUUID();
    const filename = `${text}.txt`;
    await app.s3.uploadFileBuffer(
      filename,
      Buffer.from(text),
      "text/plain",
      owner,
      docId,
    );
    await documents.insertOne({
      docId,
      userId: owner,
      filename,
      originalName: filename,
      fileSize: text.length,
      fileType: "text/plain",
      uploadedAt: new Date(),
      processingStatus: "failed", // so that it could be processed again
    });
    await app.vectors.insertVectors([
      {
        id: chunkId,
        vector: [1, 0, 0],
        payload: { docId, userId: owner, text, chunkIndex: 0 },
      },
    ]);
    await app.neo4j.createDocumentNode(docId, owner, filename);
    await app.neo4j.createChunkNodes(docId, owner, [
      { chunkId, text, chunkIndex: 0 },
    ]);
    for (const name of ["Acme Software", "Acme Software Ltd"]) {
      await app.neo4j.createEntityNode(
        name.toLowerCase(),
        [chunkId],
        owner,
        name,
        "ORGANIZATION",
        0.9,
      );
    }
  }
  return docIds;
}

// Everything stored for a user, to compare before and after
async function snapshot(owner: string) {
  const documents = await app.mongodb.getDocumentsCollection();
  const records = await documents
    .find({ userId: owner })
    .sort({ docId: 1 })
    .toArray();
  const session = app.neo4j.getSession();
  try {
    const { records: rows } = await session.run(
      `MATCH (n {userId: $owner}) OPTIONAL MATCH (n)-[r]->(m)
       RETURN labels(n) AS labels, properties(n) AS node, type(r) AS type,
              properties(r) AS link, properties(m) AS other`,
      { owner },
    );
    const vectors = await Promise.all(
      records.map(({ docId }) => app.vectors.getDocumentChunks(docId, owner)),
    );
    const files = await app.s3.listUserFiles(owner);
    const usage = await app.mongodb.getAiUsageCollection();
    return {
      records,
      vectors,
      files: files.map(({ Key, ETag }) => ({ Key, ETag })),
      graph: rows.map((row) => JSON.stringify(row.toObject())).sort(),
      usage: await usage.find({ userId: owner }).sort({ _id: 1 }).toArray(),
    };
  } finally {
    await session.close();
  }
}

let alices: string[];
let bobs: string[];
let bobBefore: Awaited<ReturnType<typeof snapshot>>;

// The tests fill these stores and then delete them, so they must never be the
// ones the local app uses
function assertOwnStores() {
  assert.equal(process.env.MONGODB_DB_NAME, `documind_test_${run}`);
  assert.equal(app.qdrant.getCollectionName(), `documind_test_${run}`);
  assert.equal(app.s3.getBucketName(), `documind-test-${run}`);
}

before(async () => {
  app = await load();
  assertOwnStores();
  try {
    await app.init.initializeDatabases();
    running = true;
  } catch (error) {
    if (process.env.CI) throw error;
    return;
  }

  alices = await addDocuments(ALICE, "Alice's notes");
  bobs = await addDocuments(BOB, SECRET);
  await app.usage.trackUsage(BOB, "chat", async () =>
    recordUsage("embedder", 5, 0),
  );
  bobBefore = await snapshot(BOB);
  assert.equal(bobBefore.records.length, 2);
  assert.equal(bobBefore.vectors.flat().length, 2);
  assert.equal(bobBefore.files.length, 2);
  assert.ok(bobBefore.graph.length > 4);
  assert.equal(bobBefore.usage.length, 1);
  userId = ALICE;
});

after(async () => {
  const { mongodb, neo4j, qdrant, s3 } = app;
  assertOwnStores();
  // Each on its own, so that one failure doesn't leave the rest behind
  const results = await Promise.allSettled([
    neo4j.deleteUserGraph(ALICE),
    neo4j.deleteUserGraph(BOB),
    withAtlas // where the vectors go with the database, below
      ? null
      : qdrant.getQdrantClient().deleteCollection(qdrant.getCollectionName()),
    (async () => {
      for (const owner of [ALICE, BOB]) await s3.deleteUserFiles(owner);
      await s3
        .getS3Client()
        .send(new DeleteBucketCommand({ Bucket: s3.getBucketName() }));
    })(),
    (async () => {
      const { client, db } = await mongodb.connectToDatabase();
      await db.dropDatabase();
      await client.close();
    })(),
  ]);
  await neo4j.closeNeo4jConnection();
  const failed = results.find(({ status }) => status === "rejected");
  if (running && failed) throw (failed as PromiseRejectedResult).reason;
});

// The response's text, which must hold nothing of Bob's
async function assertPrivate(response: Response, status: number) {
  const text = await response.text();
  assert.equal(response.status, status, text);
  assert.ok(!text.includes(SECRET), text);
  for (const id of [BOB, ...bobs]) assert.ok(!text.includes(id), text);
  return text;
}

check("the document list only has the user's own", async () => {
  const response = await app.documentsRoute.GET(request("/api/documents"));
  const text = await assertPrivate(response, 200);
  assert.equal(JSON.parse(text).pagination.totalItems, 2);
});

check("another user's document can't be opened or changed", async () => {
  const [docId] = bobs;
  const path = `/api/documents/${docId}`;
  await assertPrivate(
    await app.documentRoute.GET(request(path), params(docId)),
    404,
  );
  await assertPrivate(
    await app.download.GET(request(path), params(docId)),
    404,
  );
  await assertPrivate(
    await app.documentRoute.PATCH(
      request(path, "PATCH", { originalName: "Mine now" }),
      params(docId),
    ),
    404,
  );
  await assertPrivate(
    await app.reprocess.POST(request(path, "POST"), params(docId)),
    404,
  );
  await assertPrivate(
    await app.documentsRoute.DELETE(request(`/api/documents?docId=${docId}`)),
    404,
  );

  const [own] = alices;
  assert.equal(
    (await app.download.GET(request("/api/documents"), params(own))).status,
    200,
  );
});

check("search only finds the user's own text", async () => {
  const find = (body: object) =>
    app.search.POST(
      request("/api/search", "POST", { query: "secret", ...body }),
    );

  const all = await assertPrivate(await find({ userId: ALICE }), 200);
  assert.equal(JSON.parse(all).total, 2);
  const asked = await assertPrivate(
    await find({ userId: ALICE, docIds: bobs }),
    200,
  );
  assert.equal(JSON.parse(asked).total, 0);
  await assertPrivate(await find({ userId: BOB }), 403);

  // Search also drops text without a record in MongoDB, which would hide a
  // missing filter in the vector search
  const vectors = await app.vectors.searchVectors([1, 0, 0], ALICE, 100);
  assert.deepEqual(
    vectors.map(({ payload }) => payload?.userId),
    [ALICE, ALICE],
  );
  assert.deepEqual(
    await app.vectors.searchVectors([1, 0, 0], ALICE, 100, 0.2, bobs),
    [],
  );
});

check("chat only reads the user's own text", async () => {
  const ask = (body: object) =>
    app.chat.POST(request("/api/chat", "POST", { query: "secret?", ...body }));

  passages = [];
  await assertPrivate(await ask({ userId: ALICE }), 200);
  assert.deepEqual(passages, ["Alice's notes", "Alice's notes"]);

  passages = [];
  await assertPrivate(await ask({ userId: ALICE, docIds: bobs }), 200);
  assert.deepEqual(passages, []);
  await assertPrivate(await ask({ userId: BOB }), 403);

  // Two questions, added up in one record for the day
  const { usage } = await snapshot(ALICE);
  const chat = usage.filter(({ task }) => task === "chat");
  assert.deepEqual(
    chat.map(({ calls, inputTokens }) => [calls, inputTokens]),
    [[2, 10]],
  );
});

check("the graph only has the user's own", async () => {
  const load = (query: string) =>
    app.graph.GET(request(`/api/graph?includeChunks=true${query}`));

  const all = JSON.parse(await assertPrivate(await load(""), 200));
  assert.equal(
    all.data.nodes.filter((node: { type: string }) => node.type === "Document")
      .length,
    2,
  );
  const asked = JSON.parse(
    await (await load(`&docIds=${bobs.join(",")}`)).text(),
  );
  assert.deepEqual(asked.data, { nodes: [], edges: [], documentCount: 0 });
});

check("nothing a user does changes another's data", async () => {
  for (const route of [app.cluster, app.similarity]) {
    const response = await route.POST(request("/api/graph", "POST"));
    assert.equal(response.status, 200);
  }
  const links = (await snapshot(ALICE)).graph.join("\n");
  assert.match(links, /INDUSTRY_SIMILARITY/, "the graph tools did something");

  const [own] = alices;
  const deleted = await app.documentsRoute.DELETE(
    request(`/api/documents?docId=${own}`),
  );
  assert.equal(deleted.status, 200);
  assert.equal((await app.account.DELETE()).status, 200);

  const alice = await snapshot(ALICE);
  assert.deepEqual(alice, {
    records: [],
    vectors: [],
    files: [],
    graph: [],
    usage: [],
  });
  assert.deepEqual(await snapshot(BOB), bobBefore);
});

check("every route needs a session", async () => {
  userId = null;
  const [docId] = bobs;
  const responses = await Promise.all([
    app.documentsRoute.GET(request("/api/documents")),
    app.documentsRoute.DELETE(request(`/api/documents?docId=${docId}`)),
    app.documentRoute.GET(request("/api/documents"), params(docId)),
    app.documentRoute.PATCH(
      request("/api/documents", "PATCH", { originalName: "a" }),
      params(docId),
    ),
    app.download.GET(request("/api/documents"), params(docId)),
    app.reprocess.POST(request("/api/documents", "POST"), params(docId)),
    app.search.POST(
      request("/api/search", "POST", { query: "a", userId: BOB }),
    ),
    app.chat.POST(request("/api/chat", "POST", { query: "a", userId: BOB })),
    app.graph.GET(request("/api/graph")),
    app.cluster.POST(request("/api/graph", "POST")),
    app.similarity.POST(request("/api/graph", "POST")),
    app.topics.POST(request("/api/graph", "POST")),
    app.account.DELETE(),
  ]);
  for (const response of responses) await assertPrivate(response, 401);
  assert.deepEqual(await snapshot(BOB), bobBefore);
});
