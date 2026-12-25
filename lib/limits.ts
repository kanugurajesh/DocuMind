import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import type { ErrorResponse } from "@/types";
import { getDocumentsCollection, getRateLimitsCollection } from "./db/mongodb";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

interface Limit {
  max: number;
  seconds: number; // length of the window the requests are counted in
  message: string;
}

// The email limit is well above the IP one, so that a single attacker can't
// lock someone out of their account by failing to sign in as them
const LIMITS = {
  signInByIp: {
    max: 20,
    seconds: 15 * MINUTE,
    message: "Too many sign-in attempts.",
  },
  signInByEmail: {
    max: 50,
    seconds: 15 * MINUTE,
    message: "Too many sign-in attempts.",
  },
  register: {
    max: 10,
    seconds: HOUR,
    message: "Too many accounts created from this network.",
  },
  chat: {
    max: 10,
    seconds: MINUTE,
    message: "You're asking questions too quickly.",
  },
  search: {
    max: 30,
    seconds: MINUTE,
    message: "You're searching too quickly.",
  },
  upload: {
    max: 30,
    seconds: HOUR,
    message: "You've uploaded too many files in a short time.",
  },
  reprocess: {
    max: 30,
    seconds: HOUR,
    message: "You've processed documents again too many times.",
  },
  graphCluster: {
    max: 10,
    seconds: HOUR,
    message: "You've clustered entities too many times.",
  },
  graphSimilarity: {
    max: 10,
    seconds: HOUR,
    message: "You've compared documents too many times.",
  },
  graphTopics: {
    max: 10,
    seconds: HOUR,
    message: "You've extracted topics too many times.",
  },
} satisfies Record<string, Limit>;

export type LimitName = keyof typeof LIMITS | "dailyQuestions";

function getLimit(name: LimitName): Limit {
  if (name !== "dailyQuestions") return LIMITS[name];
  const max = Number(process.env.MAX_QUESTIONS_PER_DAY) || 50;
  return {
    max,
    seconds: DAY,
    message: `You've reached the limit of ${max} questions a day.`,
  };
}

let indexReady: Promise<unknown> | null = null;

// Count a request by `key` (a user ID, IP address or email). Returns how many
// seconds to wait if it is over the limit, or null if it may go ahead.
export async function countRequest(
  name: LimitName,
  key: string,
): Promise<number | null> {
  const { max, seconds } = getLimit(name);
  const counters = await getRateLimitsCollection();

  // Lets MongoDB delete counters whose window has passed
  indexReady ??= counters
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error) => {
      indexReady = null;
      throw error;
    });
  await indexReady;

  const now = Date.now() / 1000;
  const windowStart = Math.floor(now / seconds) * seconds;
  const windowEnd = windowStart + seconds;
  // Hashed so emails and IP addresses aren't stored as plain text
  const hashedKey = createHash("sha256").update(key).digest("hex");

  const counter = await counters.findOneAndUpdate(
    { _id: `${name}:${hashedKey}:${windowStart}` },
    {
      $inc: { count: 1 },
      $setOnInsert: { expiresAt: new Date(windowEnd * 1000) },
    },
    { upsert: true, returnDocument: "after" },
  );

  if ((counter?.count ?? 1) <= max) return null;
  return Math.max(1, Math.ceil(windowEnd - now));
}

// For API routes: the 429 response to send, or null if the request may go ahead
export async function limitRequests(
  name: LimitName,
  key: string,
): Promise<NextResponse<ErrorResponse> | null> {
  const retryAfter = await countRequest(name, key);
  if (retryAfter === null) return null;
  return NextResponse.json(
    {
      success: false,
      error: `${getLimit(name).message} Try again in ${formatWait(retryAfter)}.`,
    },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}

export function formatWait(seconds: number): string {
  const [size, unit] =
    seconds > HOUR
      ? [HOUR, "hour"]
      : seconds > MINUTE
        ? [MINUTE, "minute"]
        : [1, "second"];
  const count = Math.ceil(seconds / size);
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

// The last address is the one our own proxy added; the client can put anything
// before it. With no proxy in front, the whole header can be forged.
export function getClientIp(headers: Headers): string {
  const address = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (!address) return "unknown";

  const ipv4 = address.match(/(?:^|:)(\d+\.\d+\.\d+\.\d+)$/);
  if (ipv4) return ipv4[1];
  if (!address.includes(":")) return address;

  // One IPv6 customer controls a whole /64, so count that as one address
  const [start, end] = address.split("::");
  const groups = start ? start.split(":") : [];
  if (end !== undefined) {
    const last = end ? end.split(":") : [];
    const missing = Math.max(0, 8 - groups.length - last.length);
    groups.push(...Array(missing).fill("0"), ...last);
  }
  return groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":");
}

// Why a user can't store another file of this size, or null if they can.
// Uploads running at the same moment can slip past together; the upload rate
// limit keeps that small.
export async function getQuotaError(
  userId: string,
  fileSize: number,
): Promise<string | null> {
  const maxDocuments = Number(process.env.MAX_DOCUMENTS_PER_USER) || 50;
  const maxStorageMB = Number(process.env.MAX_STORAGE_MB_PER_USER) || 100;

  const documents = await getDocumentsCollection();
  const [used] = await documents
    .aggregate<{ count: number; bytes: number }>([
      { $match: { userId } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          bytes: { $sum: "$fileSize" },
        },
      },
    ])
    .toArray();
  if ((used?.count ?? 0) >= maxDocuments) {
    return `You've reached the limit of ${maxDocuments} documents. Delete some to upload more.`;
  }
  if ((used?.bytes ?? 0) + fileSize > maxStorageMB * 1024 * 1024) {
    return `This file would take you over your ${maxStorageMB}MB of storage. Delete some documents to make room.`;
  }
  return null;
}
