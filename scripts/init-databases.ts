// Prepares the databases and the storage bucket named in the environment. Run it
// before the first start and after an update; repeating it changes nothing.
//
//   npm run db:init
import { initializeDatabases } from "../lib/db/init";
import { connectToDatabase } from "../lib/db/mongodb";
import { closeNeo4jConnection } from "../lib/db/neo4j";

initializeDatabases()
  .then(() => console.log("Everything is ready."))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeNeo4jConnection();
    await (await connectToDatabase()).client.close();
  })
  .catch(() => {}); // MongoDB was unreachable, which is already reported
