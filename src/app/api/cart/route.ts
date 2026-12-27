import { z } from "zod";
import { addToCart, clearCart, viewCart } from "@/commerce/cart";
import { getDb } from "@/db/client";
import { requireUser, route } from "@/lib/http";

const body = z.object({
  dish_id: z.string().max(100), quantity: z.number().int().min(0).max(50), mode: z.enum(["add", "set"]).default("set"), replace_cart: z.boolean().optional(),
});

export const GET = () => route(async () => viewCart(await requireUser()));
export const POST = (request: Request) => route(async () => {
  const user = await requireUser();
  const cart = await addToCart(user, body.parse(await request.json()));
  // The user emptied the cart by hand, so limits they gave Genie for that order end with it.
  if (cart.items.length === 0) await clearCart(user.id, await getDb());
  return cart;
});
