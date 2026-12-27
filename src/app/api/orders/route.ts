import { z } from "zod";
import { listOrders, placeOrder } from "@/commerce/orders";
import { requireUser, route } from "@/lib/http";

const body = z.object({ confirmation_id: z.string().max(100) });

export const GET = () => route(async () => ({ orders: await listOrders(await requireUser()) }));
export const POST = (request: Request) => route(async () =>
  placeOrder(await requireUser(), body.parse(await request.json()).confirmation_id));
