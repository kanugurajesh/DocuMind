import { type Db, MongoClient, type ObjectId } from "mongodb";

declare global {
  var _mongoConnection: Promise<MongoClient> | null | undefined;
}

let connection: Promise<MongoClient> | null = null;

function getMongoUri(): string {
  const mode = process.env.MONGODB_MODE === "local" ? "local" : "cloud";

  if (mode === "local") {
    return (
      process.env.MONGODB_LOCAL_URI ?? "mongodb://localhost:27017/documind"
    );
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error(
      "MONGODB_URI environment variable is not set (required for cloud mode)",
    );
  }
  return uri;
}

// Connect once per process. A failed attempt is forgotten so the next request
// tries again; once connected, the driver recovers from outages by itself.
function getConnection(): Promise<MongoClient> {
  // Development reloads this module, so the connection is kept outside it
  if (process.env.NODE_ENV === "development") {
    global._mongoConnection ??= connect(() => {
      global._mongoConnection = null;
    });
    return global._mongoConnection;
  }
  connection ??= connect(() => {
    connection = null;
  });
  return connection;
}

async function connect(onError: () => void): Promise<MongoClient> {
  try {
    return await new MongoClient(getMongoUri()).connect();
  } catch (error) {
    onError();
    throw error;
  }
}

export async function connectToDatabase(): Promise<{
  client: MongoClient;
  db: Db;
}> {
  const client = await getConnection();
  const db = client.db(process.env.MONGODB_DB_NAME);
  return { client, db };
}

export async function getDocumentsCollection() {
  const { db } = await connectToDatabase();
  return db.collection("documents");
}

// User record for AUTH_MODE=local (email/password stored via Auth.js Credentials provider)
export interface LocalUserDoc {
  _id?: ObjectId;
  email: string;
  passwordHash: string;
  firstName?: string;
  lastName?: string;
  imageUrl?: string | null;
  createdAt: Date;
}

export async function getUsersCollection() {
  const { db } = await connectToDatabase();
  return db.collection<LocalUserDoc>("users");
}

// How many requests a user, IP address or email made in one time window
export interface RateLimitDoc {
  _id: string;
  count: number;
  expiresAt: Date;
}

export async function getRateLimitsCollection() {
  const { db } = await connectToDatabase();
  return db.collection<RateLimitDoc>("rate_limits");
}

// Marks an account that is being deleted, so uploads still in progress stop
export interface AccountDeletionDoc {
  _id: string; // the user's ID
  expiresAt: Date;
}

export async function getAccountDeletionsCollection() {
  const { db } = await connectToDatabase();
  return db.collection<AccountDeletionDoc>("account_deletions");
}

// The AI tokens a user's requests used in one day
export interface AiUsageDoc {
  _id: string; // the four fields below, so that each day has one record
  day: string; // YYYY-MM-DD, in UTC
  userId: string;
  task: "chat" | "search" | "documents" | "topics";
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  expiresAt: Date;
}

export async function getAiUsageCollection() {
  const { db } = await connectToDatabase();
  return db.collection<AiUsageDoc>("ai_usage");
}

// Create the indexes the app relies on. Safe to repeat.
export async function ensureIndexes() {
  const documents = await getDocumentsCollection();
  await documents.createIndex({ docId: 1 }, { unique: true });
  // Also serves every query that filters by userId alone
  await documents.createIndex({ userId: 1, uploadedAt: -1 });

  const users = await getUsersCollection();
  await users.createIndex({ email: 1 }, { unique: true });

  const usage = await getAiUsageCollection();
  await usage.createIndex({ userId: 1 });
  await usage.createIndex({ day: 1 });
  await usage.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
}
