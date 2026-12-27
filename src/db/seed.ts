// npm run db:seed: creates the tables and loads the dataset into DATABASE_URL (or the local .pglite folder).
import { signUp, type ProfileInput } from "@/commerce/users";
import { getDb } from "./client";
import { seed } from "./seed-data";

const db = await getDb();
if (process.env.DATABASE_URL) await seed(db, (sql) => db.query(sql));
const [counts] = await db.query(
  "SELECT (SELECT count(*)::int FROM restaurants) AS restaurants, (SELECT count(*)::int FROM dishes) AS dishes",
);
console.log("Seeded", counts);

// Public test logins, listed in the README. Running this again leaves existing ones alone.
const DEMO_PASSWORD = "twiggy-demo";
const demos: [email: string, name: string, profile: ProfileInput][] = [
  ["asha@twiggy.test", "Asha", { diet: "veg", allergens: ["peanut"], city: "Bengaluru", area: "Indiranagar", budget: 500 }],
  ["rohan@twiggy.test", "Rohan", { diet: "nonveg", allergens: ["shellfish"], city: "Mumbai", area: "Bandra West", budget: 800 }],
  ["jinal@twiggy.test", "Jinal", { diet: "jain", allergens: [], city: "Pune", area: "Koregaon Park" }],
];
for (const [email, name, profile] of demos) {
  await signUp(email, name, DEMO_PASSWORD, profile).then(() => console.log("Created", email), (e: Error) => console.log(email, "-", e.message));
}
process.exit(0);
