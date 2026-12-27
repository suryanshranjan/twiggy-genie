import { cancelOrder } from "@/commerce/orders";
import { requireUser, route } from "@/lib/http";

export const POST = (_: Request, { params }: { params: Promise<{ id: string }> }) =>
  route(async () => cancelOrder(await requireUser(), (await params).id));
