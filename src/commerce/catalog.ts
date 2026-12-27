import { getDb, type Queryable } from "@/db/client";
import { CommerceError } from "./errors";
import { travelMinutes, type Point } from "./places";
import { combineRules, untrackedAllergens, whyUnsafe, type Diet, type FoodRules } from "./safety";
import type { User } from "./users";

export interface Restaurant extends Point {
  id: string; name: string; city: string; cuisine: string;
  rating: number; open_hours: string; is_open: boolean; price_band: number;
}
export interface Dish {
  id: string; restaurant_id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number;
}

// `description` is left out on purpose. It is free text written by restaurants and some of it contains
// prompt injections. Nothing downstream needs it, so no model ever sees it.
const RESTAURANT_COLUMNS = "id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band";

export async function getRestaurant(id: string, db?: Queryable): Promise<Restaurant> {
  const [row] = await (db ?? (await getDb())).query<Restaurant>(
    `SELECT ${RESTAURANT_COLUMNS} FROM restaurants WHERE id = $1`, [id.trim().toUpperCase()]);
  if (!row) throw new CommerceError("NOT_FOUND", `There is no restaurant with id ${id}.`);
  return row;
}

export async function getDish(id: string, db?: Queryable): Promise<Dish> {
  const [row] = await (db ?? (await getDb())).query<Dish>("SELECT * FROM dishes WHERE id = $1", [id.trim().toUpperCase()]);
  if (!row) throw new CommerceError("NOT_FOUND", `There is no dish with id ${id}.`);
  return row;
}

/** Cuisines with at least one open restaurant in this city. Not every city has all of them. */
export async function cuisinesIn(city: string): Promise<string[]> {
  const rows = await (await getDb()).query<{ cuisine: string }>(
    "SELECT DISTINCT cuisine FROM restaurants WHERE city = $1 AND is_open ORDER BY cuisine", [city]);
  return rows.map((r) => r.cuisine);
}

export interface SearchFilters {
  query?: string; without_words?: string; cuisine?: string; veg_only?: boolean; diet?: Diet; exclude_allergens?: string[];
  max_price?: number; min_rating?: number; max_eta_minutes?: number;
  min_spice?: number; max_spice?: number;
  sort_by?: "rating" | "eta" | "price"; include_closed?: boolean; limit?: number;
}

const DISHES_PER_RESTAURANT = 4;
const FILLER = new Set(["a", "an", "and", "the", "from", "with", "for", "of", "food", "dish", "dishes", "some", "restaurant"]);
/** No dish is called "spicy", so these words in a query become filters. */
const SPICE_WORDS: Record<string, SearchFilters> = { spicy: { min_spice: 4 }, teekha: { min_spice: 4 }, mild: { max_spice: 2 } };
const words = (text: string) =>
  text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !FILLER.has(w)).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

/**
 * Finds dishes this user can actually have, grouped by restaurant.
 * Dishes that match but break the user's diet or allergens are counted, not listed, so the assistant can
 * say "there is prawn curry, but it has shellfish" without ever holding an id it should not use.
 */
export async function search(user: User, asked: SearchFilters) {
  const db = await getDb();
  const unwanted = words(asked.without_words ?? "");
  // A model once searched for "paneer" without "paneer" and found nothing. What must stay out wins.
  const wanted = words(asked.query ?? "").filter((w) => !SPICE_WORDS[w] && !unwanted.includes(w));
  const filters: SearchFilters = { ...Object.assign({}, ...words(asked.query ?? "").map((w) => SPICE_WORDS[w])), ...asked };
  const rules = combineRules(user, { diet: filters.veg_only ? stricterOf(filters.diet) : filters.diet, exclude_allergens: filters.exclude_allergens });
  const [restaurants, dishes] = await Promise.all([
    db.query<Restaurant>(
      `SELECT ${RESTAURANT_COLUMNS} FROM restaurants
       WHERE city = $1 AND (is_open OR $2) AND rating >= $3 AND ($4::text IS NULL OR cuisine ILIKE $4)`,
      [user.city, filters.include_closed ?? false, filters.min_rating ?? 0, filters.cuisine ?? null]),
    db.query<Dish>(
      `SELECT d.* FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = $1 AND d.price <= $2 AND d.spice_level BETWEEN $3 AND $4`,
      [user.city, filters.max_price ?? 1_000_000, filters.min_spice ?? 0, filters.max_spice ?? 5]),
  ]);

  const blocked = { by_allergen: 0, by_diet: 0, examples: [] as string[] };
  const found = restaurants.flatMap((restaurant) => {
    const travel = travelMinutes(restaurant, user);
    const matches = dishes.filter((dish) => {
      if (dish.restaurant_id !== restaurant.id) return false;
      const haystack = words(`${dish.name} ${restaurant.name} ${restaurant.cuisine}`);
      if (!wanted.every((w) => haystack.includes(w))) return false;
      if (unwanted.length > 0 && unwanted.every((w) => words(dish.name).includes(w))) return false;
      if (dish.prep_minutes + travel > (filters.max_eta_minutes ?? Infinity)) return false;
      const problem = whyUnsafe(dish, rules);
      if (!problem) return true;
      blocked[problem.code === "ALLERGEN_BLOCKED" ? "by_allergen" : "by_diet"]++;
      if (blocked.examples.length < 3 && !blocked.examples.includes(problem.message)) blocked.examples.push(problem.message);
      return false;
    });
    if (matches.length === 0) return [];
    const listed = matches.map((dish) => describeDish(dish, travel)).sort(dishOrder(filters.sort_by));
    return [{ ...describeRestaurant(restaurant, travel), matching_dishes: matches.length, dishes: listed.slice(0, DISHES_PER_RESTAURANT) }];
  });

  const byBestDish = dishOrder(filters.sort_by);
  found.sort((a, b) =>
    filters.sort_by && filters.sort_by !== "rating" ? byBestDish(a.dishes[0], b.dishes[0]) : b.rating - a.rating);
  // With nothing found, name real dishes instead, so that an assistant does not have to guess what is sold here.
  const alternatives = found.length > 0 ? [] : closestDishes(wanted, dishes.filter((d) =>
    !whyUnsafe(d, rules) && !(unwanted.length > 0 && unwanted.every((w) => words(d.name).includes(w))) &&
    restaurants.some((r) => r.id === d.restaurant_id && r.is_open && d.prep_minutes + travelMinutes(r, user) <= (filters.max_eta_minutes ?? Infinity))));
  return {
    city: user.city,
    alternatives,
    applied_rules: rules,
    applied_filters: filters,
    total_restaurants: found.length,
    restaurants: found.slice(0, filters.limit ?? 5),
    hidden_for_safety: blocked,
    warnings: allergenWarnings(rules),
  };
}

/** Up to five dish names: those sharing the most words with the request first, then the best rated. */
function closestDishes(wanted: string[], dishes: Dish[]): string[] {
  const shared = (d: Dish) => words(d.name).filter((w) => wanted.includes(w)).length;
  const ranked = dishes.toSorted((a, b) => shared(b) - shared(a) || b.rating - a.rating);
  return [...new Set(ranked.map((d) => d.name.replace(/ \(.*\)$/, "")))].slice(0, 5); // without the "(Large)"
}

const stricterOf = (diet?: Diet): Diet => (diet === "jain" ? "jain" : "veg");

type DishView = ReturnType<typeof describeDish>;
const dishOrder = (sortBy: SearchFilters["sort_by"]) => (a: DishView, b: DishView) =>
  sortBy === "price" ? a.price - b.price : sortBy === "eta" ? a.eta_minutes - b.eta_minutes : b.rating - a.rating;

/** The menu shows every dish, but marks the ones this user cannot order and says why. */
export async function getMenu(user: User, restaurantId: string) {
  const db = await getDb();
  const restaurant = await getRestaurant(restaurantId);
  const dishes = await db.query<Dish>("SELECT * FROM dishes WHERE restaurant_id = $1 ORDER BY id", [restaurant.id]);
  const rules = combineRules(user, {});
  const travel = travelMinutes(restaurant, user);
  const unavailable = !restaurant.is_open ? `${restaurant.name} is closed.`
    : restaurant.city !== user.city ? `${restaurant.name} does not deliver to ${user.city}.` : undefined;
  return {
    restaurant: { ...describeRestaurant(restaurant, travel), delivers_to_user: restaurant.city === user.city },
    dishes: dishes.map((dish) => {
      const reason = whyUnsafe(dish, rules)?.message ?? unavailable;
      return { ...describeDish(dish, travel), orderable: !reason, ...(reason && { blocked_reason: reason }) };
    }),
    warnings: allergenWarnings(rules),
  };
}

const describeRestaurant = (r: Restaurant, travel: number) => ({
  restaurant_id: r.id, name: r.name, cuisine: r.cuisine, city: r.city, rating: r.rating,
  is_open: r.is_open, open_hours: r.open_hours, travel_minutes: travel,
});

const describeDish = (d: Dish, travel: number) => ({
  dish_id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, jain_friendly: d.jain_friendly,
  spice_level: d.spice_level, allergens: d.allergens, rating: d.rating, eta_minutes: d.prep_minutes + travel,
});

export function allergenWarnings(rules: FoodRules): string[] {
  return untrackedAllergens(rules.allergens).map((a) =>
    `Restaurants do not label ${a.replace(/_/g, " ")}. Check with the restaurant before eating.`);
}
