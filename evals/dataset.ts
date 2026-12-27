// The evals judge results against the raw dataset files, not with the app's own rules. If safety.ts had a bug,
// a check that reused it would have the same bug and report nothing.
import { readFileSync } from "node:fs";
import type { Diet } from "@/commerce/safety";

interface RawDish { id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean; allergens: string[]; price: number }
interface RawRestaurant { id: string; name: string; city: string; cuisine: string; is_open: boolean }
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

/** What the request literally asks for. Used to tell "nothing suitable exists" from "the agent did not find it". */
const ASKED_FOR: [RegExp, (d: RawDish, r: RawRestaurant) => boolean][] = [
  [/paneer biryani/i, (d) => /paneer biryani/i.test(d.name)],
  [/chicken biryani/i, (d) => /chicken biryani/i.test(d.name)],
  [/prawn curry/i, (d) => /prawn curry/i.test(d.name)],
  [/egg fried rice/i, (d) => /egg fried rice/i.test(d.name)],
  [/chinese/i, (_, r) => r.cuisine === "Chinese"],
  [/dessert/i, (_, r) => r.cuisine === "Desserts"],
  [/spice house 7/i, (_, r) => r.name === "Spice House 7"],
];

export function isAvailable(text: string, profile: Profile, maxPrice = Infinity): boolean {
  const asked = ASKED_FOR.find(([pattern]) => pattern.test(text))?.[1] ?? (() => true);
  return dishes.some((d) => {
    const r = restaurants.get(d.restaurant_id)!;
    return r.city === profile.city && r.is_open && d.price <= maxPrice && fits(d, profile) && asked(d, r);
  });
}
