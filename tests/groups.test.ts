import { expect, test } from "vitest";
import { addToCart, viewCart } from "@/commerce/cart";
import { addAsGuest, closeGroup, joinGroup, openGroup, viewGroup } from "@/commerce/groups";
import { placeOrder, previewOrder } from "@/commerce/orders";
import { getDb } from "@/db/client";
import { findDishes, newUser } from "./helpers";

const code = (expected: string) => expect.objectContaining({ code: expected });

/** A host whose cart holds one dish from a restaurant that sells everything these tests need. */
async function shared(profile = {}) {
  const [veg, nonveg, dairy, nut] = await Promise.all([findDishes({ veg: "veg", not: "dairy" }), findDishes({ veg: "nonveg", not: "dairy" }), findDishes({ veg: "veg", has: "dairy" }), findDishes({ has: "peanut" })]);
  const at = (dishes: typeof veg, r: string) => dishes.find((d) => d.restaurant_id === r);
  const r = veg.map((d) => d.restaurant_id).find((id) => at(nonveg, id) && at(dairy, id) && at(nut, id))!;
  const host = await newUser({ diet: "nonveg", ...profile });
  const dishes = { veg: at(veg, r)!, nonveg: at(nonveg, r)!, dairy: at(dairy, r)!, nut: at(nut, r)! };
  await addToCart(host, { dish_id: dishes.veg.id, quantity: 1, mode: "add" });
  return { host, dishes, link: (await openGroup(host)).code! };
}

test("a guest in another city adds a dish, and the host sees who added it", async () => {
  const { host, dishes, link } = await shared();
  const guest = await newUser({ city: "Mumbai" });
  await addAsGuest(guest, link, dishes.nonveg.id);
  await addAsGuest(guest, link, dishes.nonveg.id);
  expect((await viewCart(host)).items.find((i) => i.dish_id === dishes.nonveg.id)?.quantity).toBe(2);
  expect((await viewGroup(host)).added).toMatchObject([{ dish: dishes.nonveg.name, quantity: 2 }]);
  expect((await viewCart(guest)).items).toEqual([]);
  expect((await openGroup(host)).code).toBe(link);
});

test("a dish must be safe for the guest and for the host", async () => {
  const { host, dishes, link } = await shared({ diet: "veg", allergens: ["peanut"] });
  const lactose = await newUser({ allergens: ["dairy"] }), anyone = await newUser();
  await expect(addAsGuest(lactose, link, dishes.dairy.id)).rejects.toEqual(code("ALLERGEN_BLOCKED"));
  await expect(addAsGuest(anyone, link, dishes.nonveg.id)).rejects.toThrow("does not fit the rules of");
  await expect(addAsGuest(anyone, link, dishes.nut.id)).rejects.toThrow("does not fit the rules of"); // and not why
  expect((await viewCart(host)).items).toHaveLength(1);
  const orderable = (await joinGroup(lactose, link)).dishes.filter((d) => d.orderable).map((d) => d.dish_id);
  expect(orderable).toContain(dishes.veg.id);
  for (const d of [dishes.dairy, dishes.nonveg, dishes.nut]) expect(orderable).not.toContain(d.id);
});

test("a dish added after the preview cannot slip into the order", async () => {
  const { host, dishes, link } = await shared();
  const { confirmation_id } = await previewOrder(host);
  await addAsGuest(await newUser(), link, dishes.nonveg.id);
  await expect(placeOrder(host, confirmation_id)).rejects.toEqual(code("CART_CHANGED"));
});

test("a guest cannot see the host's address, email or profile", async () => {
  const { host, link } = await shared({ allergens: ["shellfish"], address: "Flat 9" });
  const seen = JSON.stringify(await joinGroup(await newUser(), link));
  for (const secret of [host.id, host.email, host.address, "Flat 9"]) expect(seen).not.toContain(secret);
});

test("the link ends when the host orders, closes it, or a day passes", async () => {
  const guest = await newUser();
  const ordered = await shared(), closed = await shared(), old = await shared();
  await placeOrder(ordered.host, (await previewOrder(ordered.host)).confirmation_id);
  await closeGroup(closed.host);
  await (await getDb()).query("UPDATE groups SET expires_at = now() WHERE host_id = $1", [old.host.id]);
  for (const { link, dishes } of [ordered, closed, old]) await expect(addAsGuest(guest, link, dishes.veg.id)).rejects.toEqual(code("NOT_FOUND"));
  expect((await openGroup(old.host)).code).not.toBe(old.link);
  await expect(joinGroup(guest, "guess")).rejects.toEqual(code("NOT_FOUND"));
});

test("an empty cart cannot be shared, and a guest cannot switch the restaurant", async () => {
  await expect(openGroup(await newUser())).rejects.toEqual(code("CART_EMPTY"));
  const { dishes, link } = await shared();
  const other = (await findDishes({})).find((d) => d.restaurant_id !== dishes.veg.restaurant_id)!;
  await expect(addAsGuest(await newUser(), link, other.id)).rejects.toEqual(code("DIFFERENT_RESTAURANT"));
});
