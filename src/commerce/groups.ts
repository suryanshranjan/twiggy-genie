import { randomBytes } from "node:crypto";
import { getDb, type Queryable } from "@/db/client";
import { changeCart, readCart, viewCart } from "./cart";
import { getDish, getMenu } from "./catalog";
import { CommerceError } from "./errors";
import { combineRules, whyUnsafe } from "./safety";
import { userById, type User } from "./users";

/**
 * Group orders. The host shares a link to their cart. Whoever has it can log in and ADD dishes, nothing else:
 * only the host can remove dishes, see the address or place the order. If someone adds a dish after the host saw
 * the bill, the host's confirmation no longer matches the cart, so nobody can slip a dish into a confirmed order.
 */
const HOURS_OPEN = 24;
const firstName = (user: User) => user.name.split(" ")[0];

/** Starts sharing the host's cart, or returns the link that is already open. */
export async function openGroup(host: User) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.query("SELECT 1 FROM carts WHERE user_id = $1 FOR UPDATE", [host.id]);
    if (!(await readCart(host, tx)).restaurant) throw new CommerceError("CART_EMPTY", "Add a dish first. It decides which restaurant the group orders from.");
    await tx.query("DELETE FROM groups WHERE host_id = $1 AND expires_at <= now()", [host.id]);
    await tx.query(
      `INSERT INTO groups (host_id, code, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3)) ON CONFLICT (host_id) DO NOTHING`,
      [host.id, randomBytes(16).toString("base64url"), HOURS_OPEN]);
  });
  return viewGroup(host);
}

export async function closeGroup(host: User) {
  await (await getDb()).query("DELETE FROM groups WHERE host_id = $1", [host.id]);
  return viewGroup(host);
}

/** For the host: the link, and who added what. */
export async function viewGroup(host: User) {
  const db = await getDb();
  const [group] = await db.query<{ code: string }>("SELECT code FROM groups WHERE host_id = $1 AND expires_at > now()", [host.id]);
  return { code: group?.code ?? null, added: group ? await addedBy(host.id, db) : [] };
}

const addedBy = (hostId: string, db: Queryable) => db.query<{ guest: string; dish: string; quantity: number }>(
  `SELECT a.guest_name AS guest, d.name AS dish, a.quantity FROM group_additions a JOIN dishes d ON d.id = a.dish_id
   WHERE a.host_id = $1 ORDER BY a.guest_name, d.name`, [hostId]);

async function hostOf(code: string, db: Queryable): Promise<User> {
  const [group] = await db.query<{ host_id: string }>("SELECT host_id FROM groups WHERE code = $1 AND expires_at > now()", [code]);
  const host = group && (await userById(group.host_id, db));
  if (!host) throw new CommerceError("NOT_FOUND", "This group order is finished, or the link is wrong. Ask for a new link.");
  return host;
}

/** For a guest: the shared cart and the menu, with every dish that is unsafe for the guest or for the host marked. */
export async function joinGroup(guest: User, code: string) {
  const db = await getDb();
  const host = await hostOf(code, db);
  const cart = await viewCart(host);
  if (!cart.restaurant) throw new CommerceError("NOT_FOUND", "The cart is empty at the moment. Ask the host to add a dish first.");
  // The food goes to the host, so the guest's own city does not matter. What the guest may eat does.
  const [menu, hostMenu] = await Promise.all([
    getMenu({ ...host, diet: guest.diet, allergens: guest.allergens }, cart.restaurant.restaurant_id),
    getMenu(host, cart.restaurant.restaurant_id),
  ]);
  const fitsHost = new Set(hostMenu.dishes.filter((d) => d.orderable).map((d) => d.dish_id));
  return {
    host: firstName(host), is_host: host.id === guest.id, restaurant: menu.restaurant, warnings: menu.warnings,
    items: cart.items.map(({ dish_id, name, quantity, line_total, veg_type }) => ({ dish_id, name, quantity, line_total, veg_type })),
    total: cart.total, added: await addedBy(host.id, db),
    dishes: menu.dishes.map((d) => (d.orderable && !fitsHost.has(d.dish_id)
      ? { ...d, orderable: false, blocked_reason: "Does not fit the rules of this group order." } : d)),
  };
}

/** A guest adds one portion. It must suit the guest, and then pass every rule of the host's cart like any other change. */
export async function addAsGuest(guest: User, code: string, dishId: string) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const dish = await getDish(dishId, tx);
    const unsafe = whyUnsafe(dish, combineRules(guest, {}));
    if (unsafe) throw unsafe;

    const host = await hostOf(code, tx);
    await tx.query("SELECT 1 FROM carts WHERE user_id = $1 FOR UPDATE", [host.id]);
    await hostOf(code, tx); // again, now that nobody can order or close the cart meanwhile
    const { restaurant } = await readCart(host, tx);
    if (restaurant?.id !== dish.restaurant_id) throw new CommerceError("DIFFERENT_RESTAURANT", "This group is ordering from another restaurant now. Reload the page.");
    try {
      await changeCart(host, { dish_id: dish.id, quantity: 1, mode: "add" }, tx);
    } catch (error) {
      // The reason is about the host's allergies or budget, which are not the guest's business.
      if (error instanceof CommerceError) throw new CommerceError(error.code, `${dish.name} does not fit the rules of ${firstName(host)}'s order, so it was not added.`);
      throw error;
    }
    await tx.query(
      `INSERT INTO group_additions AS a (host_id, dish_id, guest_id, guest_name, quantity) VALUES ($1, $2, $3, $4, 1)
       ON CONFLICT (host_id, dish_id, guest_id) DO UPDATE SET quantity = a.quantity + 1`, [host.id, dish.id, guest.id, firstName(guest)]);
    return { added: dish.name };
  });
}
