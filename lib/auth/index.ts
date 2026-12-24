// Unified server-side auth for both modes. Downstream callers only ever
// destructure `{ userId }` from auth() or check currentUser() for truthiness,
// so both branches just need to match those two shapes — not Clerk's full
// AuthObject/User types. Dynamic imports keep whichever SDK isn't active
// (Auth.js vs Clerk) out of the eagerly-evaluated module graph.

export interface NormalizedUser {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  imageUrl?: string | null;
  emailAddresses: { emailAddress: string }[];
}

function isLocalAuth(): boolean {
  return process.env.AUTH_MODE === "local";
}

export async function auth(): Promise<{ userId: string | null }> {
  if (isLocalAuth()) {
    const { auth: localAuth } = await import("@/auth");
    const session = await localAuth();
    const userId = session?.user?.id;
    // The session is a signed cookie, so it outlives a deleted account
    if (!userId || !(await localUserExists(userId))) return { userId: null };
    return { userId };
  }

  const { auth: clerkAuth } = await import("@clerk/nextjs/server");
  return clerkAuth();
}

async function localUserExists(userId: string): Promise<boolean> {
  const { getUsersCollection } = await import("@/lib/db/mongodb");
  const { ObjectId } = await import("mongodb");
  const users = await getUsersCollection();
  const user = await users.findOne(
    { _id: new ObjectId(userId) },
    { projection: { _id: 1 } },
  );
  return user !== null;
}

// Delete the user's login. Succeeds if it is already gone.
export async function deleteLogin(userId: string): Promise<void> {
  if (isLocalAuth()) {
    const { getUsersCollection } = await import("@/lib/db/mongodb");
    const { ObjectId } = await import("mongodb");
    const users = await getUsersCollection();
    await users.deleteOne({ _id: new ObjectId(userId) });
    return;
  }

  const { clerkClient } = await import("@clerk/nextjs/server");
  const clerk = await clerkClient();
  try {
    await clerk.users.deleteUser(userId);
  } catch (error) {
    if ((error as { status?: number })?.status !== 404) throw error;
  }
}

export async function currentUser(): Promise<NormalizedUser | null> {
  if (isLocalAuth()) {
    const { auth: localAuth } = await import("@/auth");
    const session = await localAuth();
    if (!session?.user) return null;

    return {
      id: session.user.id,
      firstName: session.user.firstName ?? null,
      lastName: session.user.lastName ?? null,
      imageUrl: session.user.imageUrl ?? null,
      emailAddresses: session.user.email
        ? [{ emailAddress: session.user.email }]
        : [],
    };
  }

  const { currentUser: clerkCurrentUser } = await import(
    "@clerk/nextjs/server"
  );
  return clerkCurrentUser();
}
