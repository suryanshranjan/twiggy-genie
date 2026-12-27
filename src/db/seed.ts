// npm run db:seed: creates the tables and loads the dataset into DATABASE_URL (or the local .pglite folder).
import { getDb } from "./client";
import { seed } from "./seed-data";

const db = await getDb();
if (process.env.DATABASE_URL) await seed(db, (sql) => db.query(sql));
const [counts] = await db.query(
  "SELECT (SELECT count(*)::int FROM restaurants) AS restaurants, (SELECT count(*)::int FROM dishes) AS dishes",
);
console.log("Seeded", counts);
process.exit(0);
