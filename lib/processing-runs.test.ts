import assert from "node:assert/strict";
import { before, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";

// The real routes and checks, with stand-ins for the session, MongoDB and the
// workflow runtime
type Doc = Record<string, unknown>;

class HookConflictError extends Error {
  static is = (error: unknown) => error instanceof HookConflictError;
}
class HookNotFoundError extends Error {
  static is = (error: unknown) => error instanceof HookNotFoundError;
}

let sessionUser: string | null;
let docs: Doc[];
let runs: Set<string>; // tokens of the runs in progress
let runtimeDown: boolean;
let lookups: number;
let onLookup: () => void; // runs while a document's run is looked up

// Just the operators the code uses
function matches(query: Doc, doc: Doc): boolean {
  return Object.entries(query).every(([key, want]) => {
    if (key === "$or") return (want as Doc[]).some((q) => matches(q, doc));
    const value = doc[key];
    if (want === null || typeof want !== "object") return value === want;
    const { $in, $exists, $not, ...other } = want as {
      $in?: unknown[];
      $exists?: boolean;
      $not?: { $gt: Date };
    };
    assert.deepEqual(other, {}, "operator the stand-in doesn't know");
    if ($in) return $in.includes(value);
    if ($exists !== undefined) return (value !== undefined) === $exists;
    return !(value instanceof Date && value > ($not?.$gt as Date));
  });
}
function update(doc: Doc, { $set, $unset }: { $set: Doc; $unset?: Doc }) {
  Object.assign(doc, $set);
  for (const key of Object.keys($unset ?? {})) delete doc[key];
}
const cursor = (found: Doc[]) => {
  const self = {
    project: () => self,
    sort: () => self,
    skip: () => self,
    limit: () => self,
    toArray: async () => found,
  };
  return self;
};
const documents = {
  find: (query: Doc) => cursor(docs.filter((doc) => matches(query, doc))),
  findOne: async (query: Doc) => docs.find((doc) => matches(query, doc)),
  countDocuments: async (query: Doc) =>
    docs.filter((doc) => matches(query, doc)).length,
  updateOne: async (query: Doc, change: { $set: Doc }) => {
    const doc = docs.find((other) => matches(query, other));
    if (doc) update(doc, change);
  },
  findOneAndUpdate: async (query: Doc, change: { $set: Doc }) => {
    const doc = docs.find((other) => matches(query, other));
    if (!doc) return null;
    const old = { ...doc };
    update(doc, change);
    return old;
  },
};

const modules: Record<string, Record<string, unknown>> = {
  "@/lib/auth": { auth: async () => ({ userId: sessionUser }) },
  "@/lib/limits": { limitRequests: async () => null },
  "@/lib/db/mongodb": { getDocumentsCollection: async () => documents },
  "@/lib/db/neo4j": { deleteDocumentGraph: async () => {} },
  "@/lib/db/vectors": { deleteVectorsByDocId: async () => {} },
  "@/lib/storage/s3": { deleteFile: async () => {} },
  "@/workflows/process-document": { processDocument: async () => {} },
  "workflow/errors": { HookConflictError, HookNotFoundError },
  "workflow/api": {
    start: async (_: unknown, _args: unknown, options: Doc) => {
      if (runtimeDown) throw new Error("The runtime is down");
      const { token } = options.hook as { token: string };
      if (runs.has(token)) throw new HookConflictError();
      runs.add(token);
    },
    getHookByToken: async (token: string) => {
      lookups++;
      onLookup();
      if (runtimeDown) throw new Error("The runtime is down");
      if (!runs.has(token)) throw new HookNotFoundError();
    },
  },
};

let list: () => Promise<Response>;
let reprocess: (docId: string) => Promise<Response>;

before(async () => {
  for (const [name, namedExports] of Object.entries(modules)) {
    mock.module(name, { namedExports });
  }
  const { GET } = await import("@/app/api/documents/route");
  const { POST } = await import("@/app/api/documents/[docId]/reprocess/route");
  const request = () => new NextRequest("http://localhost:3000/api/documents");
  list = () => GET(request());
  reprocess = (docId) =>
    POST(request(), { params: Promise.resolve({ docId }) });
});

const HOUR_AGO = () => new Date(Date.now() - 60 * 60 * 1000);
beforeEach(() => {
  sessionUser = "user-1";
  docs = [
    {
      docId: "a",
      userId: "user-1",
      processingStatus: "processing",
      uploadedAt: HOUR_AGO(),
      updatedAt: HOUR_AGO(),
    },
  ];
  runs = new Set();
  runtimeDown = false;
  lookups = 0;
  onLookup = () => {};
});

for (const status of ["pending", "processing"]) {
  test(`a ${status} document without a run is marked failed`, async () => {
    docs[0].processingStatus = status;
    const { documents } = await (await list()).json();
    assert.equal(documents[0].processingStatus, "failed");
    assert.match(documents[0].errorMessage, /stopped/);
  });
}

test("a document with a run is left alone, and not looked up every time", async () => {
  runs.add("document:a");
  await list();
  await list();
  assert.equal(docs[0].processingStatus, "processing");
  assert.equal(lookups, 1);
});

test("a document from before `updatedAt` existed is checked too", async () => {
  delete docs[0].updatedAt;
  await list();
  assert.equal(docs[0].processingStatus, "failed");
});

test("a document uploaded just now is given time to start", async () => {
  docs[0].uploadedAt = new Date();
  delete docs[0].updatedAt;
  await list();
  assert.equal(docs[0].processingStatus, "processing");
});

test("a document that finishes during the check stays completed", async () => {
  onLookup = () => {
    docs[0].processingStatus = "completed";
  };
  await list();
  assert.equal(docs[0].processingStatus, "completed");
});

test("the list still loads when runs can't be looked up", async () => {
  runtimeDown = true;
  const response = await list();
  assert.equal(response.status, 200);
  assert.equal(docs[0].processingStatus, "processing");
});

test("another user's documents aren't touched", async () => {
  sessionUser = "user-2";
  await list();
  assert.equal(lookups, 0);
  docs[0].processingStatus = "failed";
  assert.equal((await reprocess("a")).status, 404);
  assert.equal(docs[0].processingStatus, "failed");
});

test("reprocessing needs a session", async () => {
  sessionUser = null;
  assert.equal((await reprocess("a")).status, 401);
});

test("a failed document is processed again, once", async () => {
  Object.assign(docs[0], { processingStatus: "failed", errorMessage: "Bad" });
  const statuses = (await Promise.all([reprocess("a"), reprocess("a")])).map(
    ({ status }) => status,
  );
  assert.deepEqual(statuses.sort(), [200, 409]);
  assert.equal(docs[0].processingStatus, "pending");
  assert.equal(docs[0].errorMessage, undefined);
  assert.equal(runs.size, 1);
});

test("a completed document is only processed again if its graph is incomplete", async () => {
  docs[0].processingStatus = "completed";
  assert.equal((await reprocess("a")).status, 409);
  docs[0].graphIncomplete = true;
  assert.equal((await reprocess("a")).status, 200);
});

test("a document being deleted isn't processed again", async () => {
  Object.assign(docs[0], {
    processingStatus: "failed",
    deletingAt: new Date(),
  });
  assert.equal((await reprocess("a")).status, 409);
  assert.equal(runs.size, 0);
});

test("a document is put back as it was when no run could start", async () => {
  Object.assign(docs[0], { processingStatus: "failed", errorMessage: "Bad" });
  runs.add("document:a"); // the failed run is still ending
  assert.equal((await reprocess("a")).status, 409);
  assert.equal(docs[0].processingStatus, "failed");

  runtimeDown = true;
  assert.equal((await reprocess("a")).status, 500);
  assert.equal(docs[0].processingStatus, "failed");
  assert.equal(docs[0].errorMessage, "Bad");
});
