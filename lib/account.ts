import { deleteUserUsage } from "./ai-usage";
import { deleteLogin } from "./auth";
import {
  getAccountDeletionsCollection,
  getDocumentsCollection,
} from "./db/mongodb";
import { deleteUserGraph } from "./db/neo4j";
import { deleteUserVectors } from "./db/vectors";
import { deleteUserFiles } from "./storage/s3";

// Longer than any request or session token still in use can last
const MARKER_LIFETIME_MS = 60 * 60 * 1000;

// Delete a user's documents, everything derived from them, and their login.
// Throws if any step fails. Every step can be repeated, and the login goes
// last, so the user can still sign in and try again.
export async function deleteAccount(userId: string): Promise<void> {
  const deletions = await getAccountDeletionsCollection();
  await deletions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await deletions.updateOne(
    { _id: userId },
    { $set: { expiresAt: new Date(Date.now() + MARKER_LIFETIME_MS) } },
    { upsert: true },
  );

  try {
    const documents = await getDocumentsCollection();
    // Tells processDocument to stop and clean up if it is still running
    await documents.updateMany(
      { userId },
      { $set: { deletingAt: new Date() } },
    );

    // Same order as deleting one document: what search and chat read goes
    // first, and the records last
    await deleteUserVectors(userId);
    await Promise.all([deleteUserFiles(userId), deleteUserGraph(userId)]);
    await documents.deleteMany({ userId });
    await deleteUserUsage(userId);

    await deleteLogin(userId);
  } catch (error) {
    // The account still exists, so let it upload again
    await deletions.deleteOne({ _id: userId }).catch(() => {});
    throw error;
  }
}

export async function isAccountBeingDeleted(userId: string): Promise<boolean> {
  const deletions = await getAccountDeletionsCollection();
  return (await deletions.findOne({ _id: userId })) !== null;
}
