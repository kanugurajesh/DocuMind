import assert from "node:assert/strict";
import { before, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";

// The real routes, account deletion and processing pipeline, with in-memory
// stand-ins for the session and the four stores
type Doc = { docId: string; userId: string; [field: string]: unknown };
type Owned = { docId: string; userId: string };

let sessionUser: string | null;
let docs: Doc[];
let vectors: Owned[];
let graph: Owned[];
let files: string[];
let logins: string[];
let usage: Array<{ userId: string }>;
let marked: Set<string>;
let failing: string | null; // the step that throws
let onEntities: () => Promise<void>; // runs while a document is processed
let onUpload: () => Promise<void>; // runs while a file is being stored
let started: unknown[]; // arguments of each background run

const step = (name: string) => {
  if (failing === name) throw new Error(`${name} is down`);
};
const matches = (query: Partial<Doc>) => (doc: Doc) =>
  Object.entries(query).every(([key, value]) => doc[key] === value);
const isOwned = (docId: string, userId: string) => (item: Owned) =>
  item.docId === docId && item.userId === userId;

const documents = {
  insertOne: async (doc: Doc) => void docs.push(doc),
  findOne: async (query: Partial<Doc>) => docs.find(matches(query)) ?? null,
  updateOne: async (query: Partial<Doc>, update: { $set: object }) => {
    const doc = docs.find(matches(query));
    if (doc) Object.assign(doc, update.$set);
  },
  updateMany: async (query: Partial<Doc>, update: { $set: object }) => {
    for (const doc of docs.filter(matches(query))) {
      Object.assign(doc, update.$set);
    }
  },
  deleteOne: async (query: Partial<Doc>) => {
    const doc = docs.find(matches(query));
    docs = docs.filter((other) => other !== doc);
  },
  deleteMany: async (query: Partial<Doc>) => {
    step("mongodb");
    docs = docs.filter((doc) => !matches(query)(doc));
  },
};

const modules: Record<string, Record<string, unknown>> = {
  "@/lib/auth": {
    auth: async () => ({ userId: sessionUser }),
    deleteLogin: async (userId: string) => {
      step("login");
      logins = logins.filter((login) => login !== userId);
    },
  },
  "@/lib/limits": {
    limitRequests: async () => null,
    getQuotaError: async () => null,
  },
  "@/lib/db/mongodb": {
    getDocumentsCollection: async () => documents,
    getAccountDeletionsCollection: async () => ({
      createIndex: async () => "expiresAt_1",
      updateOne: async ({ _id }: { _id: string }) => void marked.add(_id),
      deleteOne: async ({ _id }: { _id: string }) => void marked.delete(_id),
      findOne: async ({ _id }: { _id: string }) =>
        marked.has(_id) ? { _id } : null,
    }),
    getAiUsageCollection: async () => ({
      deleteMany: async ({ userId }: { userId: string }) => {
        step("usage");
        usage = usage.filter((record) => record.userId !== userId);
      },
    }),
  },
  "@/lib/db/qdrant": {
    initializeQdrantCollection: async () => {},
    insertVectors: async (points: Array<{ payload: Owned }>) => {
      step("insert");
      vectors.push(...points.map(({ payload }) => payload));
    },
    deleteUserVectors: async (userId: string) => {
      step("qdrant");
      vectors = vectors.filter((vector) => vector.userId !== userId);
    },
    deleteVectorsByDocId: async (docId: string, userId: string) => {
      vectors = vectors.filter((vector) => !isOwned(docId, userId)(vector));
    },
  },
  "@/lib/db/neo4j": {
    ensureNeo4jConstraints: async () => {},
    createDocumentNode: async (docId: string, userId: string) =>
      void graph.push({ docId, userId }),
    createChunkNodes: async () => {},
    getDocumentChunkTexts: async () => [{ id: "chunk", text: "text" }],
    getDocumentEntities: async () => [],
    deleteUserGraph: async (userId: string) => {
      step("neo4j");
      graph = graph.filter((node) => node.userId !== userId);
    },
    deleteDocumentGraph: async (docId: string, userId: string) => {
      graph = graph.filter((node) => !isOwned(docId, userId)(node));
    },
  },
  "@/lib/storage/s3": {
    uploadFileBuffer: async (
      name: string,
      _buffer: Buffer,
      _type: string,
      userId: string,
      docId: string,
    ) => {
      await onUpload();
      files.push(`${userId}/${docId}/${name}`);
      return { blobUrl: "" };
    },
    downloadFile: async () => Buffer.from("Some text to read."),
    deleteFile: async (key: string) => {
      files = files.filter((file) => file !== key);
    },
    deleteUserFiles: async (userId: string) => {
      step("storage");
      files = files.filter((file) => !file.startsWith(`${userId}/`));
    },
  },
  "@/lib/ai/embeddings": {
    generateEmbeddings: async (texts: string[]) => texts.map(() => [1]),
  },
  "@/lib/ai/entities": {
    processEntityGroups: async (_groups: unknown, userId: string) => {
      await onEntities();
      graph.push({ docId: "a", userId }); // written after the deletion
    },
    processCrossDocumentEntityResolution: async () => {},
  },
  // Outside the workflow runtime the steps are plain functions, run once
  workflow: {
    FatalError: class extends Error {},
    RetryableError: class extends Error {},
    getStepMetadata: () => ({ attempt: 1 }),
    experimental_lock: async () => ({ [Symbol.asyncDispose]: async () => {} }),
  },
  "workflow/api": {
    start: async (_workflow: unknown, ...args: unknown[]) => {
      step("start");
      started.push(args);
    },
  },
};

let deleteAccountRoute: () => Promise<Response>;
let deleteDocumentRoute: (request: NextRequest) => Promise<Response>;
let uploadRoute: (request: NextRequest) => Promise<Response>;
let processDocument: typeof import("@/workflows/process-document").processDocument;

before(async () => {
  for (const [name, namedExports] of Object.entries(modules)) {
    mock.module(name, { namedExports });
  }
  deleteAccountRoute = (await import("@/app/api/account/route")).DELETE;
  deleteDocumentRoute = (await import("@/app/api/documents/route")).DELETE;
  uploadRoute = (await import("@/app/api/upload/route")).POST;
  ({ processDocument } = await import("@/workflows/process-document"));
});

beforeEach(() => {
  sessionUser = "user-1";
  const owned = [
    { docId: "a", userId: "user-1" },
    { docId: "b", userId: "user-1" },
    { docId: "c", userId: "user-10" },
  ];
  docs = owned.map((doc) => ({
    ...doc,
    filename: "f.txt",
    fileType: "text/plain",
  }));
  vectors = [...owned];
  graph = [...owned];
  files = owned.map(({ docId, userId }) => `${userId}/${docId}/f.txt`);
  logins = ["user-1", "user-10"];
  usage = [{ userId: "user-1" }, { userId: "user-10" }];
  marked = new Set();
  failing = null;
  onEntities = async () => {};
  onUpload = async () => {};
  started = [];
});

function left(userId: string) {
  return {
    docs: docs.filter((doc) => doc.userId === userId).length,
    vectors: vectors.filter((vector) => vector.userId === userId).length,
    graph: graph.filter((node) => node.userId === userId).length,
    files: files.filter((file) => file.startsWith(`${userId}/`)).length,
    logins: logins.filter((login) => login === userId).length,
    usage: usage.filter((record) => record.userId === userId).length,
  };
}
const nothing = {
  docs: 0,
  vectors: 0,
  graph: 0,
  files: 0,
  logins: 0,
  usage: 0,
};
const otherUser = {
  docs: 1,
  vectors: 1,
  graph: 1,
  files: 1,
  logins: 1,
  usage: 1,
};

test("deleting an account removes all of that user's data and no one else's", async () => {
  assert.equal((await deleteAccountRoute()).status, 200);
  assert.deepEqual(left("user-1"), nothing);
  assert.deepEqual(left("user-10"), otherUser);
});

test("deleting an account needs a session", async () => {
  sessionUser = null;
  assert.equal((await deleteAccountRoute()).status, 401);
  assert.equal(docs.length, 3);
  assert.equal(logins.length, 2);
});

for (const name of [
  "qdrant",
  "neo4j",
  "storage",
  "mongodb",
  "usage",
  "login",
]) {
  test(`the login is kept for a retry when ${name} fails`, async () => {
    failing = name;
    assert.equal((await deleteAccountRoute()).status, 500);
    assert.equal(left("user-1").logins, 1);
    assert.equal(marked.size, 0, "uploads work again");

    failing = null;
    assert.equal((await deleteAccountRoute()).status, 200);
    assert.deepEqual(left("user-1"), nothing);
  });
}

function upload() {
  const form = new FormData();
  form.append("file", new File(["text"], "new.txt", { type: "text/plain" }));
  return uploadRoute(
    new NextRequest("http://localhost:3000/api/upload", {
      method: "POST",
      body: form,
    }),
  );
}

test("an upload in progress leaves nothing behind", async () => {
  onUpload = async () => {
    assert.equal((await deleteAccountRoute()).status, 200);
  };
  assert.equal((await upload()).status, 403);
  assert.deepEqual(left("user-1"), nothing);
  assert.equal(started.length, 0);
});

test("an upload starts one run, given only the IDs", async () => {
  const { docId } = await (await upload()).json();
  assert.deepEqual(started, [
    [[docId, "user-1"], { hook: { token: `document:${docId}` } }],
  ]);
});

test("an upload that can't be processed leaves nothing behind", async () => {
  const before = left("user-1");
  failing = "start";
  assert.equal((await upload()).status, 500);
  assert.deepEqual(left("user-1"), before);
});

test("a document being processed leaves nothing behind", async () => {
  onEntities = async () => {
    assert.equal((await deleteAccountRoute()).status, 200);
  };
  const result = await processDocument("a", "user-1");
  assert.equal(result.success, false);
  assert.deepEqual(left("user-1"), nothing);
  assert.deepEqual(left("user-10"), otherUser);
});

test("deleting one document while it is processed leaves its siblings", async () => {
  onEntities = async () => {
    const response = await deleteDocumentRoute(
      new NextRequest("http://localhost:3000/api/documents?docId=a"),
    );
    assert.equal(response.status, 200);
  };
  await processDocument("a", "user-1");
  assert.deepEqual(left("user-1"), { ...otherUser });
});

test("a document that isn't deleted is processed as before", async () => {
  const result = await processDocument("a", "user-1");
  assert.equal(result.success, true);
  assert.equal(docs[0].processingStatus, "completed");
});

test("processing a document again replaces its chunks and graph", async () => {
  await processDocument("a", "user-1");
  const once = { vectors: vectors.length, graph: graph.length };
  const result = await processDocument("a", "user-1");
  assert.equal(result.success, true);
  assert.deepEqual({ vectors: vectors.length, graph: graph.length }, once);
  assert.equal(vectors.filter(isOwned("a", "user-1")).length, 1);
  assert.equal(vectors.filter(isOwned("b", "user-1")).length, 1);
  assert.deepEqual(left("user-10"), otherUser);
});

test("a retry after storing fails leaves one copy", async () => {
  failing = "insert";
  await processDocument("a", "user-1");
  assert.equal(docs[0].processingStatus, "failed");

  failing = null;
  await processDocument("a", "user-1");
  assert.equal(docs[0].processingStatus, "completed");
  assert.equal(vectors.filter(isOwned("a", "user-1")).length, 1);
  // One document node and one from the entities
  assert.equal(graph.filter(isOwned("a", "user-1")).length, 2);
});

test("a document whose entities can't be extracted is still searchable", async () => {
  onEntities = async () => {
    throw new Error("The model is down");
  };
  await processDocument("a", "user-1");
  assert.equal(docs[0].processingStatus, "completed");
  assert.equal(docs[0].graphIncomplete, true);

  onEntities = async () => {};
  await processDocument("a", "user-1");
  assert.equal(docs[0].graphIncomplete, false);
});
