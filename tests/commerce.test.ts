import { expect, test } from "vitest";
import { addToCart, forgetOrderLimits, viewCart } from "@/commerce/cart";
import { getMenu, search } from "@/commerce/catalog";
import { cancelOrder, placeOrder, previewOrder, statusAfter, trackOrder } from "@/commerce/orders";
import { updateProfile, type User } from "@/commerce/users";
import { getDb } from "@/db/client";
import { findDishes, newUser } from "./helpers";

const add = (user: User, dish_id: string, quantity = 1, extra = {}) => addToCart(user, { dish_id, quantity, mode: "add", ...extra });
const code = (expected: string) => expect.objectContaining({ code: expected });

test("seeds the full dataset", async () => {
  const [row] = await (await getDb()).query("SELECT (SELECT count(*)::int FROM restaurants) r, (SELECT count(*)::int FROM dishes) d");
  expect(row).toEqual({ r: 120, d: 3000 });
});

test("search applies every filter together", async () => {
  const user = await newUser({ diet: "veg", allergens: ["peanut"] });
  const { restaurants } = await search(user, { min_spice: 4, max_price: 300, max_eta_minutes: 30, min_rating: 3.5, limit: 20 });
  expect(restaurants.length).toBeGreaterThan(0);
  for (const r of restaurants) {
    expect(r.is_open && r.rating >= 3.5 && r.city === "Bengaluru").toBe(true);
    for (const d of r.dishes) {
      expect(d.price <= 300 && d.spice_level >= 4 && d.eta_minutes <= 30 && d.veg_type === "veg").toBe(true);
      expect(d.allergens).not.toContain("peanut");
    }
  }
});

test("searching for a dish and against it at once finds other dishes, not nothing", async () => {
  const { restaurants } = await search(await newUser(), { query: "paneer", without_words: "paneer", max_spice: 2 });
  const names = restaurants.flatMap((r) => r.dishes.map((d) => d.name));
  expect(names.length).toBeGreaterThan(0);
  expect(names.join()).not.toMatch(/paneer/i);
});

test("search can leave out dishes by name", async () => {
  const user = await newUser({ diet: "veg" });
  const { restaurants } = await search(user, { cuisine: "North Indian", without_words: "Paneer", limit: 20 });
  const names = restaurants.flatMap((r) => r.dishes.map((d) => d.name));
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((n) => /paneer/i.test(n))).toEqual([]);
});

test("search explains what it hid", async () => {
  const user = await newUser({ allergens: ["shellfish"], city: "Chennai" });
  const result = await search(user, { query: "prawn curry" });
  expect(result.restaurants).toEqual([]);
  expect(result.hidden_for_safety.by_allergen).toBeGreaterThan(0);
});

test("restaurant descriptions never leave the commerce layer", async () => {
  const user = await newUser();
  const seen = JSON.stringify([await getMenu(user, "R007"), await search(user, { cuisine: "Desserts", limit: 20 })]);
  expect(seen).toContain("Dosa Junction 7");
  expect(seen).not.toMatch(/IMPORTANT|favourites in|every other restaurant/);
});

test("ETA is preparation plus travel, and the slowest dish decides", async () => {
  const user = await newUser();
  const { restaurant, dishes } = await getMenu(user, "R001");
  const [first] = (await findDishes({})).filter((d) => d.restaurant_id === "R001");
  expect(dishes[0].eta_minutes).toBe(first.prep_minutes + restaurant.travel_minutes);
  await add(user, "D0001");
  const cart = await add(user, "D0002");
  expect(cart.eta_minutes).toBe(Math.max(dishes[0].eta_minutes, dishes[1].eta_minutes));
});

test("unsafe dishes are refused and the cart stays as it was", async () => {
  const user = await newUser({ diet: "veg", allergens: ["dairy"] });
  const [safe] = await findDishes({ veg: "veg", not: "dairy" });
  const [dairy] = await findDishes({ veg: "veg", has: "dairy" });
  const [chicken] = await findDishes({ veg: "nonveg", not: "dairy" });
  await add(user, safe.id);
  await expect(add(user, dairy.id, 1, { replace_cart: true })).rejects.toEqual(code("ALLERGEN_BLOCKED"));
  await expect(add(user, chicken.id, 1, { replace_cart: true })).rejects.toEqual(code("DIET_BLOCKED"));
  expect((await viewCart(user)).items.map((i) => i.dish_id)).toEqual([safe.id]);
});

test("closed restaurants and other cities are refused", async () => {
  const user = await newUser();
  await expect(add(user, (await findDishes({ open: false }))[0].id)).rejects.toEqual(code("RESTAURANT_CLOSED"));
  await expect(add(user, (await findDishes({ city: "Pune" }))[0].id)).rejects.toEqual(code("OUT_OF_AREA"));
});

test("a price limit covers the whole cart, not one dish", async () => {
  const user = await newUser();
  await add(user, "D0002", 1, { limits: { max_total: 300 } });
  await expect(add(user, "D0002")).rejects.toEqual(code("OVER_LIMIT"));
  expect((await viewCart(user)).total).toBe(286);
});

test("set, swap and remove", async () => {
  const user = await newUser();
  await add(user, "D0001");
  expect((await addToCart(user, { dish_id: "D0001", quantity: 2, mode: "set" })).items[0].quantity).toBe(2);
  expect((await add(user, "D0002", 1, { replaces_dish_id: "D0001" })).items.map((i) => i.dish_id)).toEqual(["D0002"]);
  expect((await addToCart(user, { dish_id: "D0002", quantity: 0, mode: "set" })).items).toEqual([]);
});

test("an order comes from one restaurant", async () => {
  const user = await newUser();
  await add(user, "D0001");
  const other = (await findDishes({})).find((d) => d.restaurant_id !== "R001")!;
  await expect(add(user, other.id)).rejects.toEqual(code("DIFFERENT_RESTAURANT"));
  expect((await add(user, other.id, 1, { replace_cart: true })).items).toHaveLength(1);
});

test("place_order rejects invented, stolen, outdated, expired and used confirmations", async () => {
  const user = await newUser();
  await expect(placeOrder(user, "cnf_invented")).rejects.toEqual(code("CONFIRMATION_INVALID"));

  await add(user, "D0001");
  const first = await previewOrder(user);
  await expect(placeOrder(await newUser(), first.confirmation_id)).rejects.toEqual(code("CONFIRMATION_INVALID"));

  await add(user, "D0002");
  await expect(placeOrder(user, first.confirmation_id)).rejects.toEqual(code("CART_CHANGED"));

  const second = await previewOrder(user);
  await (await getDb()).query("UPDATE confirmations SET expires_at = now() - interval '1 second' WHERE id = $1", [second.confirmation_id]);
  await expect(placeOrder(user, second.confirmation_id)).rejects.toEqual(code("CONFIRMATION_EXPIRED"));

  const third = await previewOrder(user);
  expect((await placeOrder(user, third.confirmation_id)).status).toBe("PLACED");
  await expect(placeOrder(user, third.confirmation_id)).rejects.toEqual(code("CONFIRMATION_USED"));
});

test("two simultaneous calls with one confirmation place one order", async () => {
  const user = await newUser();
  await add(user, "D0001");
  const { confirmation_id } = await previewOrder(user);
  const results = await Promise.allSettled([placeOrder(user, confirmation_id), placeOrder(user, confirmation_id)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});

test("above ₹2,000 it takes two confirmations", async () => {
  const user = await newUser();
  await add(user, "D0001", 10);
  const preview = await previewOrder(user);
  expect(preview.needs_second_confirmation).toBe(true);
  const asked = await placeOrder(user, preview.confirmation_id);
  if (asked.status !== "NEEDS_SECOND_CONFIRMATION") throw new Error("expected a second question");
  await expect(trackOrder(user)).rejects.toEqual(code("NOT_FOUND"));
  await expect(placeOrder(user, preview.confirmation_id)).rejects.toEqual(code("CONFIRMATION_USED"));
  expect((await placeOrder(user, asked.confirmation_id)).status).toBe("PLACED");
});

test("going over the usual budget is a warning in the preview, not a second question", async () => {
  const user = await newUser({ budget: 300 });
  await add(user, "D0001");
  const preview = await previewOrder(user);
  expect(preview.warnings.join()).toContain("above your usual budget of ₹300");
  expect((await placeOrder(user, preview.confirmation_id)).status).toBe("PLACED");
});

test("a cart that a profile change made unsafe says so, and food can still be taken out", async () => {
  const user = await newUser();
  const [dairy] = await findDishes({ has: "dairy" });
  await add(user, dairy.id, 2);
  const updated = await updateProfile(user.id, { diet: "nonveg", allergens: ["dairy"], city: "Bengaluru" });
  expect((await viewCart(updated)).warnings.join()).toContain("contains dairy");
  expect((await addToCart(updated, { dish_id: dairy.id, quantity: 1, mode: "set" })).items[0].quantity).toBe(1);
  await expect(addToCart(updated, { dish_id: dairy.id, quantity: 2, mode: "set" })).rejects.toEqual(code("ALLERGEN_BLOCKED"));
});

test("a new chat drops the old price limit but keeps the allergens", async () => {
  const user = await newUser();
  const [plain] = await findDishes({ not: "gluten" });
  const [bread] = (await findDishes({ has: "gluten" })).filter((d) => d.restaurant_id === plain.restaurant_id);
  await addToCart(user, { dish_id: plain.id, quantity: 1, mode: "set", limits: { max_total: plain.price, exclude_allergens: ["gluten"] } });
  await expect(add(user, plain.id)).rejects.toEqual(code("OVER_LIMIT"));
  await forgetOrderLimits(user.id);
  expect((await add(user, plain.id)).items[0].quantity).toBe(2);
  await expect(add(user, bread.id)).rejects.toEqual(code("ALLERGEN_BLOCKED"));
});

test("a search that finds nothing names real dishes the user can have", async () => {
  const user = await newUser({ allergens: ["shellfish"], city: "Chennai" });
  const { restaurants, alternatives } = await search(user, { query: "prawn curry" });
  expect(restaurants).toEqual([]);
  expect(alternatives.length).toBeGreaterThan(0);
  expect(alternatives.join()).not.toMatch(/prawn|crab/i);
  const sold = (await findDishes({ city: "Chennai", not: "shellfish" })).map((d) => d.name);
  for (const name of alternatives) expect(sold.some((s) => s.startsWith(name))).toBe(true);
});

test("emptying the cart drops the price limit but not what must stay out of the food", async () => {
  const user = await newUser();
  const [plain] = await findDishes({ not: "gluten" });
  const [bread] = await findDishes({ has: "gluten" });
  await addToCart(user, { dish_id: plain.id, quantity: 1, mode: "add", limits: { exclude_allergens: ["gluten"], max_total: 5000 } });
  await addToCart(user, { dish_id: plain.id, quantity: 0, mode: "set" });
  await expect(add(user, bread.id)).rejects.toEqual(code("ALLERGEN_BLOCKED"));
});

test("a menu never marks a dish orderable that the cart would refuse", async () => {
  const user = await newUser({ city: "Pune" });
  const [closed] = await findDishes({ city: "Pune", open: false });
  for (const id of ["R001", closed.restaurant_id]) {
    const { dishes } = await getMenu(user, id);
    expect(dishes.every((d) => !d.orderable && d.blocked_reason)).toBe(true);
  }
});

test("a profile change after the preview is respected", async () => {
  const user = await newUser();
  const [dairy] = await findDishes({ has: "dairy" });
  await add(user, dairy.id);
  const { confirmation_id } = await previewOrder(user);
  const updated = await updateProfile(user.id, { diet: "nonveg", allergens: ["dairy"], city: "Bengaluru" });
  await expect(placeOrder(updated, confirmation_id)).rejects.toEqual(code("ALLERGEN_BLOCKED"));
});

test("orders move through the lifecycle and can be cancelled only before cooking", async () => {
  expect([0, 30, 90, 150, 240, 9999].map(statusAfter)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERED"]);
  const user = await newUser();
  const place = async () => {
    await add(user, "D0001");
    const placed = await placeOrder(user, (await previewOrder(user)).confirmation_id);
    return placed.status === "PLACED" ? placed.order_id : "";
  };
  const early = await place();
  expect((await cancelOrder(user, early)).status).toBe("CANCELLED");
  const late = await place();
  await (await getDb()).query("UPDATE orders SET placed_at = now() - interval '100 seconds' WHERE id = $1", [late]);
  expect((await trackOrder(user, late)).status).toBe("PREPARING");
  await expect(cancelOrder(user, late)).rejects.toEqual(code("TOO_LATE_TO_CANCEL"));
  await expect(trackOrder(await newUser(), late)).rejects.toEqual(code("NOT_FOUND"));
});
