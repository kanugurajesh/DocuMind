// Finds vectors in Qdrant whose document no longer exists in MongoDB, which
// earlier versions could leave behind. Lists them; deletes only with --delete.
//
//   npm run vectors:orphans
//   npm run vectors:orphans -- --delete
import { connectToDatabase, getDocumentsCollection } from "../lib/db/mongodb";
import {
  COLLECTION_NAME,
  deleteVectorsByDocId,
  getQdrantClient,
} from "../lib/db/qdrant";

type Owner = { docId: string; userId: string; vectors: number };

async function getVectorOwners(): Promise<Map<string, Owner>> {
  const client = getQdrantClient();
  const owners = new Map<string, Owner>();
  let offset: string | number | undefined;

  do {
    const page = await client.scroll(COLLECTION_NAME, {
      limit: 1000,
      offset,
      with_payload: ["docId", "userId"],
      with_vector: false,
    });
    for (const { payload } of page.points) {
      const docId = String(payload?.docId);
      const userId = String(payload?.userId);
      const key = JSON.stringify([docId, userId]);
      const owner = owners.get(key) ?? { docId, userId, vectors: 0 };
      owner.vectors++;
      owners.set(key, owner);
    }
    offset = (page.next_page_offset ?? undefined) as typeof offset;
  } while (offset !== undefined);

  return owners;
}

async function main() {
  // Vectors before records: a record is always created before its vectors, so
  // a document uploaded meanwhile can't look like an orphan
  const owners = await getVectorOwners();
  const documents = await getDocumentsCollection();
  const records = await documents
    .find({}, { projection: { _id: 0, docId: 1, userId: 1 } })
    .toArray();
  for (const { docId, userId } of records) {
    owners.delete(JSON.stringify([docId, userId]));
  }

  const orphans = [...owners.values()];
  if (orphans.length === 0) {
    console.log("No orphaned vectors found.");
    return;
  }
  console.table(orphans);

  if (!process.argv.includes("--delete")) {
    console.log(
      "Nothing was deleted. Run again with --delete to remove these.",
    );
    return;
  }
  if (records.length === 0) {
    throw new Error(
      "MongoDB has no documents at all, so this may be the wrong database. Nothing was deleted.",
    );
  }
  for (const { docId, userId } of orphans) {
    await deleteVectorsByDocId(docId, userId);
  }
  console.log(`Deleted the vectors of ${orphans.length} missing document(s).`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => (await connectToDatabase()).client.close())
  .catch(() => {}); // MongoDB was unreachable, which is already reported
