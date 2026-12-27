import { getDb, type Queryable } from "@/db/client";
import { allergenWarnings, getDish, getRestaurant, type Dish } from "./catalog";
import { CommerceError } from "./errors";
import { travelMinutes } from "./places";
import { combineRules, whyUnsafe, type Diet } from "./safety";
import type { User } from "./users";

/** Limits for this order only. They are stored with the cart and checked again at preview and at order time. */
export interface Limits { max_total?: number; max_eta_minutes?: number; diet?: Diet; exclude_allergens?: string[] }

export interface AddToCart {
  dish_id: string;
  quantity: number;
  /** "add" increases the current quantity; "set" replaces it, and set to 0 removes the dish. */
  mode: "add" | "set";
  /** Swap: remove this dish in the same step. */
  replaces_dish_id?: string;
  /** Start a new cart if the current one belongs to another restaurant. */
  replace_cart?: boolean;
  limits?: Limits;
}

type CartLine = Dish & { quantity: number };
export type Cart = Awaited<ReturnType<typeof readCart>>;

export async function readCart(user: User, db: Queryable) {
  const [row] = await db.query<{ restaurant_id: string | null; limits: Limits }>(
    "SELECT restaurant_id, limits FROM carts WHERE user_id = $1", [user.id]);
  const lines = await db.query<CartLine>(
    `SELECT d.*, c.quantity FROM cart_items c JOIN dishes d ON d.id = c.dish_id WHERE c.user_id = $1 ORDER BY d.id`, [user.id]);
  const restaurant = row?.restaurant_id && lines.length ? await getRestaurant(row.restaurant_id, db) : null;
  // An empty cart forgets its price and time limits, but not what must stay out of the food.
  const limits: Limits = lines.length ? row.limits : { diet: row?.limits.diet, exclude_allergens: row?.limits.exclude_allergens };
  return {
    restaurant, lines, limits,
    total: lines.reduce((sum, line) => sum + line.price * line.quantity, 0),
    // Dishes cook at the same time, so the slowest one decides.
    eta_minutes: restaurant ? Math.max(...lines.map((l) => l.prep_minutes)) + travelMinutes(restaurant, user) : 0,
    rules: combineRules(user, limits),
  };
}

/** Every rule a cart must satisfy. It runs on each change, at preview, and once more when the order is placed. */
export function checkCart(user: User, cart: Cart) {
  const { restaurant, lines, limits, total, eta_minutes, rules } = cart;
  if (!restaurant) throw new CommerceError("CART_EMPTY", "The cart is empty.");
  if (!restaurant.is_open) throw new CommerceError("RESTAURANT_CLOSED", `${restaurant.name} is closed and is not taking orders.`);
  if (restaurant.city !== user.city) {
    throw new CommerceError("OUT_OF_AREA", `${restaurant.name} is in ${restaurant.city}; your address is in ${user.city}.`);
  }
  for (const line of lines) {
    const problem = whyUnsafe(line, rules);
    if (problem) throw problem;
  }
  if (limits.max_total && total > limits.max_total) {
    throw new CommerceError("OVER_LIMIT", `This would cost ₹${total}, above your ₹${limits.max_total} limit for this order.`);
  }
  if (limits.max_eta_minutes && eta_minutes > limits.max_eta_minutes) {
    throw new CommerceError("TOO_SLOW", `This would take ${eta_minutes} minutes; your limit for this order is ${limits.max_eta_minutes}.`);
  }
}

/** Changes the cart and then checks the result. If any rule fails, the transaction rolls back and the cart is untouched. */
export const addToCart = async (user: User, input: AddToCart) => (await getDb()).transaction((tx) => changeCart(user, input, tx));

/** The same, inside a transaction that is already open. */
export async function changeCart(user: User, input: AddToCart, tx: Queryable) {
  const dish = await getDish(input.dish_id, tx);
  const restaurant = await getRestaurant(dish.restaurant_id, tx);

  await tx.query("INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [user.id]);
  await tx.query("SELECT 1 FROM carts WHERE user_id = $1 FOR UPDATE", [user.id]); // two calls at once take turns
  const before = await readCart(user, tx);

  const replaced = input.replaces_dish_id?.trim().toUpperCase();
  const staying = before.lines.some((line) => line.id !== replaced);
  if (before.restaurant && before.restaurant.id !== restaurant.id) {
    if (staying && !input.replace_cart) {
      throw new CommerceError("DIFFERENT_RESTAURANT",
        `The cart has items from ${before.restaurant.name}. An order comes from one restaurant, so ordering from ${restaurant.name} means starting a new cart.`);
    }
    await clearCart(user.id, tx);
  }
  if (replaced) await removeLine(user.id, replaced, tx);

  const current = before.lines.find((l) => l.id === dish.id)?.quantity ?? 0;
  const quantity = input.mode === "set" ? input.quantity : current + input.quantity;
  if (quantity > 50) throw new CommerceError("INVALID_INPUT", "At most 50 of one dish per order.");
  if (quantity === 0) {
    await removeLine(user.id, dish.id, tx);
  } else {
    await tx.query(
      `INSERT INTO cart_items (user_id, dish_id, quantity) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = EXCLUDED.quantity`, [user.id, dish.id, quantity]);
  }

  // Price and time limits belong to the old cart. What must not be in the food carries over.
  const switched = before.restaurant && before.restaurant.id !== restaurant.id;
  const kept = switched ? { diet: before.limits.diet, exclude_allergens: before.limits.exclude_allergens } : before.limits;
  const limits = mergeLimits(kept, input.limits ?? {});
  await tx.query("UPDATE carts SET restaurant_id = $2, limits = $3::jsonb WHERE user_id = $1", [user.id, restaurant.id, JSON.stringify(limits)]);

  const after = await readCart(user, tx);
  const onlyLess = !replaced && quantity < current; // taking food out is always allowed, even if the rest breaks a new rule
  if (!onlyLess) checkCart(user, after);
  return describeCart(user, after);
}

/** Safety limits only add up. For budget and time, the latest number the user gave wins. */
function mergeLimits(old: Limits, next: Limits): Limits {
  const rules = combineRules({ diet: old.diet ?? "nonveg", allergens: old.exclude_allergens ?? [] }, next);
  return {
    max_total: next.max_total ?? old.max_total,
    max_eta_minutes: next.max_eta_minutes ?? old.max_eta_minutes,
    diet: rules.diet,
    exclude_allergens: rules.allergens,
  };
}

async function removeLine(userId: string, dishId: string, db: Queryable) {
  const line = [userId, dishId.trim().toUpperCase()];
  await db.query("DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2", line);
  await db.query("DELETE FROM group_additions WHERE host_id = $1 AND dish_id = $2", line);
}

export async function clearCart(userId: string, db: Queryable) {
  await db.query("DELETE FROM cart_items WHERE user_id = $1", [userId]);
  await db.query("DELETE FROM groups WHERE host_id = $1", [userId]); // a shared link ends with its cart
  await db.query("UPDATE carts SET restaurant_id = NULL, limits = '{}' WHERE user_id = $1", [userId]);
}

export const viewCart = async (user: User) => describeCart(user, await readCart(user, await getDb()));

/** Why this cart cannot be ordered as it is, for example because the user added an allergen to their profile since. */
function problemWith(user: User, cart: Cart): string[] {
  try {
    if (cart.lines.length > 0) checkCart(user, cart);
    return [];
  } catch (error) {
    if (error instanceof CommerceError) return [error.message];
    throw error;
  }
}

/** For a new conversation: the price and time limits of the old one end. What must stay out of the food does not. */
export const forgetOrderLimits = async (userId: string) =>
  (await getDb()).query("UPDATE carts SET limits = limits - 'max_total' - 'max_eta_minutes' WHERE user_id = $1", [userId]);

export const describeCart = (user: User, cart: Cart) => ({
  restaurant: cart.restaurant && { restaurant_id: cart.restaurant.id, name: cart.restaurant.name },
  items: cart.lines.map((l) => ({
    dish_id: l.id, name: l.name, veg_type: l.veg_type, spice_level: l.spice_level, allergens: l.allergens,
    unit_price: l.price, quantity: l.quantity, line_total: l.price * l.quantity,
  })),
  total: cart.total,
  eta_minutes: cart.eta_minutes,
  warnings: [...problemWith(user, cart), ...allergenWarnings(cart.rules)],
});
