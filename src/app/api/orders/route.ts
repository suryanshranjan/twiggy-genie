import { listOrders } from "@/commerce/orders";
import { requireUser, route } from "@/lib/http";

export const GET = () => route(async () => ({ orders: await listOrders(await requireUser()) }));
