import { HeadBucketCommand } from "@aws-sdk/client-s3";
import { logError, logInfo } from "../log";
import { getBucketName, getS3Client, initializeBucket } from "../storage/s3";
import { connectToDatabase, ensureIndexes } from "./mongodb";
import { getSession, initializeNeo4jConstraints } from "./neo4j";
import { checkVectorStore, initializeVectorStore } from "./vectors";

// Create the indexes, collection, constraints and bucket the app needs. Safe to
// repeat. Run by `npm run db:init`.
export async function initializeDatabases() {
  await ensureIndexes();
  logInfo("MongoDB indexes ready");
  await initializeVectorStore();
  logInfo("Vector store ready");
  await initializeNeo4jConstraints();
  await initializeBucket();
}

// Atlas can take over 3 seconds to describe its vector index after a cold start
const CHECK_TIMEOUT_MS = 8000;

const CHECKS: Record<string, () => Promise<unknown>> = {
  MongoDB: async () => (await connectToDatabase()).db.command({ ping: 1 }),
  Vectors: checkVectorStore,
  Neo4j: async () => {
    const session = getSession();
    try {
      await session.run("RETURN 1");
    } finally {
      await session.close();
    }
  },
  Storage: () =>
    getS3Client().send(new HeadBucketCommand({ Bucket: getBucketName() })),
};

// Whether every store answers in time. The AI provider is left out: documents
// can still be read without it, and asking it uses up its rate limit.
export async function checkDatabaseHealth(): Promise<boolean> {
  const results = await Promise.all(
    Object.entries(CHECKS).map(async ([name, check]) => {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          check(),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("Timed out")),
              CHECK_TIMEOUT_MS,
            );
          }),
        ]);
        return true;
      } catch (error) {
        logError("Health check failed", error, { store: name });
        return false;
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return results.every(Boolean);
}
