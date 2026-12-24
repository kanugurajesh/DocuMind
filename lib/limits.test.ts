import assert from "node:assert/strict";
import { before, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";

// The real routes and limits, with stand-ins for the session, the databases
// and the work each route does
let userId = "user-1";
let used: { count: number; bytes: number } | undefined;
let work = 0;
const counters = new Map<string, number>();

const doWork = async () => {
  work++;
};
const modules: Record<string, Record<string, unknown>> = {
  "@/lib/auth": { auth: async () => ({ userId }) },
  "@/lib/db/mongodb": {
    getRateLimitsCollection: async () => ({
      createIndex: async () => "expiresAt_1",
      findOneAndUpdate: async ({ _id }: { _id: string }) => {
        counters.set(_id, (counters.get(_id) ?? 0) + 1);
        return { _id, count: counters.get(_id) };
      },
    }),
    getDocumentsCollection: async () => ({
      aggregate: () => ({ toArray: async () => (used ? [used] : []) }),
    }),
    getUsersCollection: async () => ({
      createIndex: async () => "email_1",
      findOne: async () => null,
      insertOne: doWork,
    }),
  },
  "@/lib/account": { isAccountBeingDeleted: async () => false },
  "@/lib/ai/chat": {
    generateChatResponse: async () => {
      work++;
      return { answer: "", sources: [], confidence: 0 };
    },
    performDocumentSearch: async () => {
      work++;
      return [];
    },
  },
  "@/lib/ai/entities": { processEntityClustering: doWork },
  "@/lib/ai/document-similarity": { processDocumentSimilarity: doWork },
  "@/lib/ai/topic-modeling": { processTopicModeling: doWork },
  "@/lib/storage/s3": { deleteFile: doWork, uploadFileBuffer: doWork },
};

type Handler = (request: NextRequest) => Promise<Response>;
const routes: Record<string, Handler> = {};
let auth: { GET: Handler; POST: Handler };
let limits: typeof import("./limits");

before(async () => {
  process.env.AUTH_MODE = "local";
  process.env.AUTH_SECRET = "test-secret";
  process.env.AUTH_TRUST_HOST = "true";
  for (const [name, namedExports] of Object.entries(modules)) {
    mock.module(name, { namedExports });
  }
  limits = await import("./limits");
  auth = await import("@/app/api/auth/[...nextauth]/route");
  routes.register = (await import("@/app/api/auth/register/route")).POST;
  routes.chat = (await import("@/app/api/chat/route")).POST;
  routes.search = (await import("@/app/api/search/route")).POST;
  routes.upload = (await import("@/app/api/upload/route")).POST;
  const reprocess = await import("@/app/api/documents/[docId]/reprocess/route");
  routes.reprocess = (request) =>
    reprocess.POST(request, { params: Promise.resolve({ docId: "a" }) });
  routes.cluster = (await import("@/app/api/graph/cluster/route")).POST;
  routes.similarity = (await import("@/app/api/graph/similarity/route")).POST;
  routes.topics = (await import("@/app/api/graph/topics/route")).POST;
});

beforeEach((context) => {
  // A fixed time, so that no test runs across the end of a window
  if ("mock" in context) {
    context.mock.timers.enable({
      apis: ["Date"],
      now: Date.UTC(2026, 0, 1, 12, 0, 1),
    });
  }
  counters.clear();
  userId = "user-1";
  used = undefined;
  work = 0;
  process.env.MAX_QUESTIONS_PER_DAY = "1000";
});

function post(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost:3000/api", {
    method: "POST",
    headers,
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
}

async function assertLimited(response: Response) {
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get("Retry-After")) > 0);
  assert.match((await response.json()).error, /Try again in \d+ \w+\.$/);
}

const question = () => post({ query: "Who?", userId });
const userRoutes: Array<[string, number, () => NextRequest]> = [
  ["chat", 10, question],
  ["search", 30, question],
  ["upload", 30, () => post(new FormData())],
  ["reprocess", 30, () => post({})],
  ["cluster", 10, () => post({})],
  ["similarity", 10, () => post({})],
  ["topics", 10, () => post({})],
];

for (const [name, max, request] of userRoutes) {
  test(`${name} is limited for one user without affecting another`, async () => {
    for (let i = 0; i < max; i++) {
      const response = await routes[name](request());
      assert.notEqual(response.status, 429, `request ${i + 1}`);
      await response.text();
    }
    const workBefore = work;
    await assertLimited(await routes[name](request()));
    assert.equal(work, workBefore);

    userId = "user-2";
    assert.notEqual((await routes[name](request())).status, 429);
  });
}

test("questions are also limited per day", async (context) => {
  process.env.MAX_QUESTIONS_PER_DAY = "2";
  assert.equal((await routes.chat(question())).status, 200);
  assert.equal((await routes.chat(question())).status, 200);

  context.mock.timers.tick(60 * 60 * 1000);
  const response = await routes.chat(question());
  assert.match((await response.clone().json()).error, /2 questions a day/);
  await assertLimited(response);

  context.mock.timers.tick(24 * 60 * 60 * 1000);
  assert.equal((await routes.chat(question())).status, 200);
});

test("registering is limited by IP address", async () => {
  const register = (ip: string) =>
    routes.register(
      post(
        { email: "a@example.com", password: "short-but-ok" },
        { "x-forwarded-for": ip },
      ),
    );
  for (let i = 0; i < 10; i++) {
    assert.equal((await register("192.0.2.1")).status, 200);
  }
  await assertLimited(await register("192.0.2.1"));
  assert.equal((await register("192.0.2.2")).status, 200);
});

// Signs in the way next-auth's signIn() does
async function signInAs(email: string, ip: string) {
  const csrf = await auth.GET(
    new NextRequest("http://localhost:3000/api/auth/csrf"),
  );
  const { csrfToken } = await csrf.json();
  return auth.POST(
    new NextRequest("http://localhost:3000/api/auth/callback/credentials", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-auth-return-redirect": "1",
        "x-forwarded-for": ip,
        cookie: csrf.headers.getSetCookie()[0].split(";")[0],
      },
      body: new URLSearchParams({ email, password: "wrong", csrfToken }),
    }),
  );
}

async function assertSignInLimited(response: Response) {
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get("Retry-After")) > 0);
  const url = new URL((await response.json()).url);
  assert.equal(url.searchParams.get("error"), "CredentialsSignin");
  assert.match(url.searchParams.get("code") ?? "", /^rate_limited_\d+$/);
}

test("signing in is limited by IP address", async (context) => {
  context.mock.method(console, "error", () => {}); // Auth.js logs each failure
  for (let i = 0; i < 20; i++) {
    const response = await signInAs(`${i}@example.com`, "192.0.2.1");
    assert.equal(response.status, 200);
    assert.match((await response.json()).url, /code=credentials/);
  }
  await assertSignInLimited(await signInAs("new@example.com", "192.0.2.1"));
  assert.equal((await signInAs("new@example.com", "192.0.2.2")).status, 200);
});

test("signing in is limited by email across IP addresses", async (context) => {
  context.mock.method(console, "error", () => {});
  for (let i = 0; i < 50; i++) {
    const response = await signInAs("a@example.com", `192.0.2.${i}`);
    assert.equal(response.status, 200);
  }
  await assertSignInLimited(await signInAs("A@example.com", "192.0.2.99"));
  assert.equal((await signInAs("b@example.com", "192.0.2.99")).status, 200);
});

test("uploads stop at the document and storage caps", async () => {
  const upload = async (size: number) => {
    const form = new FormData();
    form.append(
      "file",
      new File(["x".repeat(size)], "a.txt", { type: "text/plain" }),
    );
    const response = await routes.upload(post(form));
    return { status: response.status, error: (await response.json()).error };
  };

  used = { count: 50, bytes: 0 };
  let result = await upload(1);
  assert.equal(result.status, 403);
  assert.match(result.error, /50 documents/);

  used = { count: 1, bytes: 100 * 1024 * 1024 - 5 };
  result = await upload(6);
  assert.equal(result.status, 403);
  assert.match(result.error, /100MB/);
  assert.equal(work, 0);

  assert.equal(await limits.getQuotaError("user-1", 5), null);
});

test("files over 4.5MB are refused", async () => {
  delete process.env.MAX_FILE_SIZE_MB;
  const upload = async (size: number) => {
    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array(size)], "a.txt", { type: "text/plain" }),
    );
    const response = await routes.upload(post(form));
    return (await response.json()).error;
  };
  const limit = 4.5 * 1024 * 1024;
  assert.match(await upload(limit + 1), /4\.5MB limit/);
  // At the limit it gets past the size check, to the document cap
  used = { count: 50, bytes: 0 };
  assert.match(await upload(limit), /50 documents/);
});

test("the client IP is the one our proxy added", () => {
  const ip = (value?: string) =>
    limits.getClientIp(new Headers(value ? { "x-forwarded-for": value } : {}));
  assert.equal(ip("203.0.113.9, 192.0.2.1"), "192.0.2.1");
  assert.equal(ip("::ffff:192.0.2.1"), "192.0.2.1");
  assert.equal(ip(), "unknown");
  // The same /64 counts as one address, however it is written
  assert.equal(ip("2001:db8:0:1::5"), ip("2001:0db8:0:1:a:b:c:d"));
  assert.equal(ip("2001:db8::1"), "2001:db8:0:0");
  assert.notEqual(ip("2001:db8:0:1::5"), ip("2001:db8:0:2::5"));
  assert.equal(ip("::1"), "0:0:0:0");
});

test("waits are rounded up to a readable unit", () => {
  assert.equal(limits.formatWait(1), "1 second");
  assert.equal(limits.formatWait(61), "2 minutes");
  assert.equal(limits.formatWait(3601), "2 hours");
});
