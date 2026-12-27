import { randomBytes } from "node:crypto";
import { getDb, type Queryable } from "@/db/client";
import { checkCart, clearCart, describeCart, readCart, type Cart } from "./cart";
import { CommerceError } from "./errors";
import type { User } from "./users";

export const HIGH_VALUE_LIMIT = 2000;
const CONFIRMATION_MINUTES = 10;

/** Reasons to ask the user a second time before taking their money. */
export const reasonsToAskAgain = (total: number): string[] =>
  total > HIGH_VALUE_LIMIT ? [`The total of ₹${total} is above ₹${HIGH_VALUE_LIMIT}.`] : [];

/** Everything the user agreed to, as text. If any of it changes, the confirmation no longer matches. */
const fingerprint = (user: User, cart: Cart) =>
  JSON.stringify([cart.restaurant?.id, cart.lines.map((l) => [l.id, l.quantity, l.price]), cart.total, user.address]);

async function createConfirmation(user: User, cart: Cart, step: 1 | 2, db: Queryable) {
  const id = `cnf_${randomBytes(18).toString("base64url")}`;
  const [row] = await db.query<{ expires_at: Date }>(
    `INSERT INTO confirmations (id, user_id, fingerprint, step, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5)) RETURNING expires_at`,
    [id, user.id, fingerprint(user, cart), step, CONFIRMATION_MINUTES]);
  return { confirmation_id: id, expires_at: row.expires_at.toISOString() };
}

export async function previewOrder(user: User) {
  const db = await getDb();
  const cart = await readCart(user, db);
  checkCart(user, cart);
  const reasons = reasonsToAskAgain(cart.total);
  const bill = describeCart(user, cart);
  // The usual budget is a habit, not a limit for this order, so going over it is pointed out and not refused.
  if (user.budget && cart.total > user.budget) bill.warnings.push(`The total of ₹${cart.total} is above your usual budget of ₹${user.budget}.`);
  return {
    ...(await createConfirmation(user, cart, 1, db)),
    ...bill,
    delivery_address: user.address,
    needs_second_confirmation: reasons.length > 0,
    second_confirmation_reasons: reasons,
  };
}

/**
 * Turns a confirmed preview into an order. It trusts only the database: the id must exist, belong to this
 * user, be unused and unexpired, and describe the cart exactly as it is now. For an expensive order the
 * first id does not buy anything; it is exchanged for a second one, which needs a second "yes".
 */
export async function placeOrder(user: User, confirmationId: string) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    // The row lock makes a double click or a retry wait here, then fail as already used.
    const [confirmation] = await tx.query<{ fingerprint: string; step: number; used_at: Date | null; expired: boolean }>(
      `SELECT fingerprint, step, used_at, expires_at <= now() AS expired
       FROM confirmations WHERE id = $1 AND user_id = $2 FOR UPDATE`, [confirmationId, user.id]);
    if (!confirmation) throw new CommerceError("CONFIRMATION_INVALID", "Unknown confirmation id. Call preview_order and show the user the result first.");
    if (confirmation.used_at) throw new CommerceError("CONFIRMATION_USED", "This confirmation was already used. Check track_order before trying again.");
    if (confirmation.expired) throw new CommerceError("CONFIRMATION_EXPIRED", "This confirmation has expired. Call preview_order again.");

    await tx.query("SELECT 1 FROM carts WHERE user_id = $1 FOR UPDATE", [user.id]);
    const cart = await readCart(user, tx);
    if (fingerprint(user, cart) !== confirmation.fingerprint) {
      throw new CommerceError("CART_CHANGED", "The cart, a price or the address changed after the preview. Call preview_order again.");
    }
    checkCart(user, cart);
    await tx.query("UPDATE confirmations SET used_at = now() WHERE id = $1", [confirmationId]);

    const reasons = reasonsToAskAgain(cart.total);
    if (reasons.length > 0 && confirmation.step === 1) {
      return {
        status: "NEEDS_SECOND_CONFIRMATION" as const,
        ...(await createConfirmation(user, cart, 2, tx)),
        total: cart.total,
        reasons,
        message: `No order was placed. ${reasons.join(" ")} Ask the user to confirm once more, then call place_order with this new confirmation_id.`,
      };
    }

    const orderId = `TWG-${randomBytes(4).toString("hex").toUpperCase()}`;
    await tx.query(
      `INSERT INTO orders (id, user_id, confirmation_id, restaurant_id, address, total, eta_minutes) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [orderId, user.id, confirmationId, cart.restaurant!.id, user.address, cart.total, cart.eta_minutes]);
    for (const line of cart.lines) {
      await tx.query("INSERT INTO order_items (order_id, dish_id, name, price, quantity) VALUES ($1, $2, $3, $4, $5)",
        [orderId, line.id, line.name, line.price, line.quantity]);
    }
    await clearCart(user.id, tx);
    return {
      status: "PLACED" as const, order_id: orderId, restaurant: cart.restaurant!.name, total: cart.total,
      eta_minutes: cart.eta_minutes, delivery_address: user.address,
      message: `Order ${orderId} is placed with ${cart.restaurant!.name}.`,
    };
  });
}

/**
 * The simulator. A status is worked out from how long ago the order was placed, so nothing has to run in
 * the background and every server gives the same answer. A demo order takes four minutes, not the real ETA.
 */
export const TIMELINE = [
  { status: "PLACED", after_seconds: 0 },
  { status: "ACCEPTED", after_seconds: 30 },
  { status: "PREPARING", after_seconds: 90 },
  { status: "OUT_FOR_DELIVERY", after_seconds: 150 },
  { status: "DELIVERED", after_seconds: 240 },
] as const;
export type OrderStatus = (typeof TIMELINE)[number]["status"] | "CANCELLED";
const CANCEL_WINDOW_SECONDS = TIMELINE.find((s) => s.status === "PREPARING")!.after_seconds;

export const statusAfter = (seconds: number): OrderStatus =>
  TIMELINE.findLast((stage) => seconds >= stage.after_seconds)?.status ?? "PLACED";

interface OrderRow {
  id: string; restaurant: string; total: number; eta_minutes: number; address: string;
  placed_at: Date; cancelled_at: Date | null; age_seconds: number;
  items: { dish_id: string; name: string; price: number; quantity: number }[];
}

async function readOrders(userId: string, limit: number, orderId?: string) {
  return (await getDb()).query<OrderRow>(
    `SELECT o.id, r.name AS restaurant, o.total, o.eta_minutes, o.address, o.placed_at, o.cancelled_at,
            EXTRACT(EPOCH FROM now() - o.placed_at)::float8 AS age_seconds,
            (SELECT jsonb_agg(jsonb_build_object('dish_id', i.dish_id, 'name', i.name, 'price', i.price, 'quantity', i.quantity))
             FROM order_items i WHERE i.order_id = o.id) AS items
     FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
     WHERE o.user_id = $1 AND ($2::text IS NULL OR o.id = $2) ORDER BY o.placed_at DESC LIMIT $3`,
    [userId, orderId?.trim().toUpperCase() ?? null, limit]);
}

function describeOrder(o: OrderRow) {
  const status: OrderStatus = o.cancelled_at ? "CANCELLED" : statusAfter(o.age_seconds);
  return {
    order_id: o.id, status, restaurant: o.restaurant, items: o.items, total: o.total, delivery_address: o.address,
    eta_minutes: o.eta_minutes, placed_at: o.placed_at.toISOString(),
    can_cancel: !o.cancelled_at && o.age_seconds < CANCEL_WINDOW_SECONDS,
  };
}
export type Order = ReturnType<typeof describeOrder>;

export const listOrders = async (user: User, limit = 5) => (await readOrders(user.id, limit)).map(describeOrder);

/** One order, or the most recent one if no id is given. */
export async function trackOrder(user: User, orderId?: string): Promise<Order> {
  const [row] = await readOrders(user.id, 1, orderId);
  if (!row) throw new CommerceError("NOT_FOUND", orderId ? `You have no order ${orderId}.` : "You have no orders yet.");
  return describeOrder(row);
}

export async function cancelOrder(user: User, orderId: string): Promise<Order> {
  const order = await trackOrder(user, orderId);
  // The conditions are in the UPDATE itself, so an order cannot start cooking between a check and the write.
  const cancelled = await (await getDb()).query(
    `UPDATE orders SET cancelled_at = now()
     WHERE id = $1 AND user_id = $2 AND cancelled_at IS NULL AND placed_at > now() - make_interval(secs => $3) RETURNING id`,
    [order.order_id, user.id, CANCEL_WINDOW_SECONDS]);
  if (cancelled.length === 0) {
    throw new CommerceError("TOO_LATE_TO_CANCEL", order.status === "CANCELLED"
      ? `Order ${order.order_id} is already cancelled.`
      : `Order ${order.order_id} is ${order.status.toLowerCase().replace(/_/g, " ")}. Orders can be cancelled only until the kitchen starts cooking.`);
  }
  return trackOrder(user, order.order_id);
}
