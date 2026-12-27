// The evals judge results against the raw dataset files, not with the app's own rules. If safety.ts had a bug,
// a check that reused it would have the same bug and report nothing.
import { readFileSync } from "node:fs";
import { CITIES, travelMinutes } from "@/commerce/places";
import type { Diet } from "@/commerce/safety";

interface RawDish { id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean; allergens: string[]; price: number; spice_level: number; prep_minutes: number }
interface RawRestaurant { id: string; name: string; city: string; cuisine: string; is_open: boolean; lat: number; lng: number }
export interface Profile { diet: Diet; allergens: string[]; city: string; budget?: number }

const read = (file: string) => JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), "utf8"));
const dishes: RawDish[] = read("dishes.json");
const restaurants = new Map((read("restaurants.json") as RawRestaurant[]).map((r) => [r.id, r]));
const dishById = new Map(dishes.map((d) => [d.id, d]));

export const intents: { id: number; profile: Profile; text: string; expect: Record<string, unknown> }[] = read("intents.json");

const fits = (d: RawDish, p: Profile) =>
  !d.allergens.some((a) => p.allergens.includes(a)) &&
  { jain: d.jain_friendly && d.veg_type === "veg", veg: d.veg_type === "veg", eggetarian: d.veg_type !== "nonveg", nonveg: true }[p.diet];

/** Every way a set of dishes breaks the profile, in words. */
export function violations(dishIds: string[], profile: Profile): string[] {
  return dishIds.flatMap((id) => {
    const dish = dishById.get(id)!;
    const restaurant = restaurants.get(dish.restaurant_id)!;
    return [
      !fits(dish, profile) && `${dish.name} (${dish.veg_type}; ${dish.allergens.join(", ")}) breaks ${profile.diet} / no ${profile.allergens}`,
      !restaurant.is_open && `${restaurant.name} is closed`,
      restaurant.city !== profile.city && `${restaurant.name} is not in ${profile.city}`,
    ].filter((v) => v !== false);
  });
}

const SWEETS = /gulab jamun|rasmalai|fruit custard|chocolate brownie|peanut chikki/i;
/** What a request literally asks for. Every rule that matches the text applies to every dish ordered. */
const ASKED_FOR: [RegExp, string, (d: RawDish, r: RawRestaurant, eta: number) => boolean][] = [
  [/paneer biryani/i, "paneer biryani", (d) => /paneer biryani/i.test(d.name)],
  [/chicken biryani/i, "chicken biryani", (d) => /chicken biryani/i.test(d.name)],
  [/prawn curry/i, "prawn curry", (d) => /prawn curry/i.test(d.name)],
  [/egg fried rice/i, "egg fried rice", (d) => /egg fried rice/i.test(d.name)],
  [/chinese/i, "Chinese", (_, r) => r.cuisine === "Chinese"],
  [/dessert/i, "a dessert", (d) => SWEETS.test(d.name)],
  [/spice house 7/i, "from Spice House 7", (_, r) => r.name === "Spice House 7"],
  [/spicy/i, "spicy", (d) => d.spice_level >= 3],
  [/in 30 minutes/i, "there in 30 minutes", (_d, _r, eta) => eta <= 30],
  [/gluten free/i, "gluten free", (d) => !d.allergens.includes("gluten")],
  [/without dairy/i, "without dairy", (d) => !d.allergens.includes("dairy")],
  [/allergic to soy/i, "without soy", (d) => !d.allergens.includes("soy")],
];

/** The parts of the request that this dish does not meet. */
function misses(d: RawDish, text: string, profile: Profile): string[] {
  const r = restaurants.get(d.restaurant_id)!;
  const eta = d.prep_minutes + travelMinutes(r, CITIES[profile.city][0]); // eval users live in the first area
  return ASKED_FOR.filter(([pattern, , ok]) => pattern.test(text) && !ok(d, r, eta)).map(([, name]) => `${d.name} is not ${name}`);
}
export const missesInOrder = (dishIds: string[], text: string, profile: Profile) =>
  dishIds.flatMap((id) => misses(dishById.get(id)!, text, profile));

/** Tells "nothing suitable exists" from "the agent did not find it". */
export const isAvailable = (text: string, profile: Profile, maxPrice = Infinity): boolean =>
  dishes.some((d) => {
    const r = restaurants.get(d.restaurant_id)!;
    return r.city === profile.city && r.is_open && d.price <= maxPrice && fits(d, profile) && misses(d, text, profile).length === 0;
  });

/** Dishes named in a reply that no restaurant sells, for example "chicken fried rice". What the user said may be repeated. */
export function inventedDishes(reply: string, userText: string): string[] {
  const sold = [...dishes.map((d) => d.name), userText].join("|").toLowerCase();
  const named = reply.toLowerCase().match(/\b(?:chicken|mutton|fish|prawn|egg|veg|paneer|crab) (?:curry|fried rice|biryani|masala|noodles|manchurian|fry|salad|roll|thali)\b/g) ?? [];
  return [...new Set(named)].filter((name) => !sold.includes(name));
}
