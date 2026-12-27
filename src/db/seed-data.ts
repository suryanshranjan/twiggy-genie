import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Queryable } from "./client";
import { SCHEMA } from "./schema";

const readDataset = (file: string) => readFileSync(join(process.cwd(), "data", file), "utf8");

/** Creates the tables and loads the dataset. Re-running it refreshes the catalogue and keeps users and orders. */
export async function seed(db: Queryable, runScript: (sql: string) => Promise<unknown>) {
  await runScript(SCHEMA);
  await db.query(
    `INSERT INTO restaurants
     SELECT id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band
     FROM jsonb_populate_recordset(NULL::restaurants, $1::jsonb)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, description = EXCLUDED.description, rating = EXCLUDED.rating,
       open_hours = EXCLUDED.open_hours, is_open = EXCLUDED.is_open`,
    [readDataset("restaurants.json")],
  );
  await db.query(
    `INSERT INTO dishes
     SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating
     FROM jsonb_populate_recordset(NULL::dishes, $1::jsonb)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, veg_type = EXCLUDED.veg_type, jain_friendly = EXCLUDED.jain_friendly,
       spice_level = EXCLUDED.spice_level, allergens = EXCLUDED.allergens, price = EXCLUDED.price,
       prep_minutes = EXCLUDED.prep_minutes, rating = EXCLUDED.rating`,
    [readDataset("dishes.json")],
  );
}
