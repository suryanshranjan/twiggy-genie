import { createEvalUser, type ProfileInput } from "@/commerce/users";
import { getDb } from "@/db/client";

export const newUser = (profile: Partial<ProfileInput> = {}) =>
  createEvalUser({ diet: "nonveg", allergens: [], city: "Bengaluru", ...profile });

interface DishQuery { city?: string; veg?: string; has?: string; not?: string; open?: boolean }

/** Finds real dishes in the dataset, so tests do not depend on hand-picked ids. */
export async function findDishes({ city = "Bengaluru", veg, has, not, open = true }: DishQuery) {
  return (await getDb()).query<{ id: string; name: string; price: number; restaurant_id: string; prep_minutes: number }>(
    `SELECT d.* FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
     WHERE r.city = $1 AND r.is_open = $2 AND ($3::text IS NULL OR d.veg_type = $3)
       AND ($4::text IS NULL OR $4 = ANY(d.allergens)) AND ($5::text IS NULL OR NOT $5 = ANY(d.allergens)) ORDER BY d.id`,
    [city, open, veg ?? null, has ?? null, not ?? null]);
}
