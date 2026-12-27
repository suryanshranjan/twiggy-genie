import { z } from "zod";
import { search } from "@/commerce/catalog";
import { DIETS } from "@/commerce/safety";
import { requireUser, route } from "@/lib/http";

const number = z.coerce.number();
const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const filters = z.object({
  query: z.string(), without_words: z.string(), cuisine: z.string(), veg_only: flag, diet: z.enum(DIETS), max_price: number, min_rating: number,
  max_eta_minutes: number, min_spice: number, max_spice: number, sort_by: z.enum(["rating", "eta", "price"]),
  include_closed: flag, limit: number.int().min(1).max(50),
}).partial();

// For example: GET /api/restaurants?cuisine=Biryani&veg_only=true&max_price=300&max_eta_minutes=40
export const GET = (request: Request) => route(async () =>
  search(await requireUser(), filters.parse(Object.fromEntries(new URL(request.url).searchParams))));
