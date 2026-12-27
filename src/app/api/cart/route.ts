import { z } from "zod";
import { addToCart, viewCart } from "@/commerce/cart";
import { requireUser, route } from "@/lib/http";

const body = z.object({
  dish_id: z.string(), quantity: z.number().int().min(0).max(50), mode: z.enum(["add", "set"]).default("set"), replace_cart: z.boolean().optional(),
});

export const GET = () => route(async () => viewCart(await requireUser()));
export const POST = (request: Request) => route(async () => addToCart(await requireUser(), body.parse(await request.json())));
