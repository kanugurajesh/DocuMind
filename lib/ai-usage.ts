import { collectUsage, type UsageByModel } from "./ai/usage";
import {
  type AiUsageDoc,
  getAccountDeletionsCollection,
  getAiUsageCollection,
} from "./db/mongodb";
import { logError } from "./log";

const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_DAYS = 400; // enough to compare with the same month last year

// Run `work` and add the AI tokens it used to the user's total for today
export function trackUsage<T>(
  userId: string,
  task: AiUsageDoc["task"],
  work: () => Promise<T>,
): Promise<T> {
  return collectUsage(work, async (usage) => {
    try {
      await saveUsage(userId, task, usage);
    } catch (error) {
      // The work itself is done, so don't fail it over the bookkeeping
      logError("Could not save AI usage", error, { userId, task });
    }
  });
}

async function saveUsage(
  userId: string,
  task: AiUsageDoc["task"],
  usage: UsageByModel,
): Promise<void> {
  // Or work that was still running would leave a record of a deleted user
  const deletions = await getAccountDeletionsCollection();
  if (await deletions.findOne({ _id: userId })) return;

  const now = Date.now();
  const day = toDay(now);
  const collection = await getAiUsageCollection();
  await collection.bulkWrite(
    [...usage].map(([model, tokens]) => ({
      updateOne: {
        filter: { _id: JSON.stringify([day, userId, task, model]) },
        update: {
          $inc: { ...tokens },
          $setOnInsert: {
            day,
            userId,
            task,
            model,
            expiresAt: new Date(now + KEPT_DAYS * DAY_MS),
          },
        },
        upsert: true,
      },
    })),
  );
}

export async function deleteUserUsage(userId: string): Promise<void> {
  const collection = await getAiUsageCollection();
  await collection.deleteMany({ userId });
}

// Every user's usage over the last days, today included. For the operator only:
// no route may return it.
export async function getAllUsage(days: number): Promise<AiUsageDoc[]> {
  const collection = await getAiUsageCollection();
  const first = toDay(Date.now() - (days - 1) * DAY_MS);
  return collection.find({ day: { $gte: first } }).toArray();
}

function toDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}
