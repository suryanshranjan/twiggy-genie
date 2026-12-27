import { z } from "zod";
import { DIETS } from "@/commerce/safety";

const number = z.coerce.number();
const flag = z.enum(["true", "false"]).transform((v) => v === "true");

/** Search filters as they arrive in a URL. Shared by GET /api/restaurants and the restaurants page. */
export const searchFilters = z.object({
  query: z.string().max(100), without_words: z.string().max(100), cuisine: z.string().max(40), veg_only: flag, diet: z.enum(DIETS),
  max_price: number, min_rating: number, max_eta_minutes: number, min_spice: number, max_spice: number,
  exclude_allergens: z.string().max(200).transform((list) => list.split(",")),
  sort_by: z.enum(["rating", "eta", "price"]), include_closed: flag, limit: number.int().min(1).max(50),
}).partial();
