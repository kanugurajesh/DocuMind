import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  ListObjectVersionsCommand,
  PutBucketVersioningCommand,
  type S3Client,
} from "@aws-sdk/client-s3";

// Cloud storage with an endpoint, as used for Backblaze B2. The local MinIO
// stands in for B2, with a bucket that keeps old versions as B2's do.
//
// Needs `npm run docker:up`. Without MinIO the tests are skipped, except in CI,
// where that is an error.

// Never the real cloud bucket, whatever the environment says
const ENDPOINT = "http://localhost:9000";
const BUCKET = `documind-test-${randomUUID()}`;
Object.assign(process.env, {
  STORAGE_MODE: "cloud",
  AWS_S3_ENDPOINT: ENDPOINT,
  AWS_REGION: "us-east-1",
  AWS_ACCESS_KEY_ID: "minioadmin",
  AWS_SECRET_ACCESS_KEY: "minioadmin",
  AWS_S3_BUCKET_NAME: BUCKET,
});

type Storage = typeof import("./s3");
let s3: Storage;
let client: S3Client;
let running = false;
const sentHeaders: string[] = [];

function check(name: string, run: () => Promise<void>) {
  test(name, async (context) => {
    if (running) return run();
    context.skip("MinIO isn't running");
  });
}

const upload = (userId: string, docId: string, name: string, text = "text") =>
  s3.uploadFileBuffer(name, Buffer.from(text), "text/plain", userId, docId);

// The keys of all versions and delete markers still stored
async function stored(prefix = ""): Promise<string[]> {
  const { Versions = [], DeleteMarkers = [] } = await client.send(
    new ListObjectVersionsCommand({ Bucket: BUCKET, Prefix: prefix }),
  );
  return [...Versions, ...DeleteMarkers].map(({ Key }) => Key ?? "").sort();
}

before(async () => {
  s3 = await import("./s3");
  client = s3.getS3Client();
  assert.equal(s3.getBucketName(), BUCKET);
  try {
    await client.send(new CreateBucketCommand({ Bucket: BUCKET }));
    running = true;
  } catch (error) {
    if (process.env.CI) throw error;
    return;
  }
  await client.send(
    new PutBucketVersioningCommand({
      Bucket: BUCKET,
      VersioningConfiguration: { Status: "Enabled" },
    }),
  );
  client.middlewareStack.add(
    (next) => async (args) => {
      const { headers } = args.request as { headers: Record<string, string> };
      sentHeaders.push(...Object.keys(headers).map((h) => h.toLowerCase()));
      return next(args);
    },
    { step: "finalizeRequest", priority: "low" },
  );
});

after(async () => {
  if (!running) return;
  for (const userId of ["user_1", "user_10"]) await s3.deleteUserFiles(userId);
  await client.send(new DeleteBucketCommand({ Bucket: BUCKET }));
});

check("a file can be uploaded, read and downloaded by link", async () => {
  const { blobUrl } = await upload("user_1", "doc", "a b.txt", "hello");
  assert.equal(blobUrl, `${ENDPOINT}/${BUCKET}/user_1/doc/a b.txt`);

  const key = "user_1/doc/a b.txt";
  assert.equal((await s3.downloadFile(key)).toString(), "hello");

  const url = await s3.getFileDownloadUrl(key);
  assert.doesNotMatch(url, /checksum/i);
  assert.equal(await (await fetch(url)).text(), "hello");
  await s3.deleteFile(key);
});

check("no request has the checksum headers B2 refuses", async () => {
  assert.ok(sentHeaders.includes("authorization"));
  assert.deepEqual(
    sentHeaders.filter((h) => /checksum|x-amz-trailer/.test(h)),
    [],
  );
});

check(
  "deleting a file leaves no version of it, and no other file",
  async () => {
    await upload("user_1", "doc", "notes.txt", "first");
    await upload("user_1", "doc", "notes.txt", "second");
    await upload("user_1", "doc", "notes.txt.txt");
    assert.equal((await stored("user_1/")).length, 3);

    await s3.deleteFile("user_1/doc/notes.txt");
    assert.deepEqual(await stored("user_1/"), ["user_1/doc/notes.txt.txt"]);
  },
);

check("deleting a user's files leaves nothing of theirs only", async () => {
  await upload("user_1", "doc", "a.txt", "first");
  await upload("user_1", "doc", "a.txt", "second");
  await upload("user_10", "doc", "a.txt");
  // Hidden earlier, by a delete that kept the old versions
  await client.send(
    new DeleteObjectCommand({ Bucket: BUCKET, Key: "user_1/doc/a.txt" }),
  );

  await s3.deleteUserFiles("user_1");
  assert.deepEqual(await stored(), ["user_10/doc/a.txt"]);
});
