import { previewOrder } from "@/commerce/orders";
import { requireUser, route } from "@/lib/http";

export const POST = () => route(async () => previewOrder(await requireUser()));
