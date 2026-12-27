import { trackOrder, type OrderStatus } from "@/commerce/orders";
import { requireUser, route } from "@/lib/http";

export const maxDuration = 300;
const POLL_MS = 2000;

/** Server-sent events: one message each time the status changes, until the order is delivered or cancelled. */
export const GET = (request: Request, { params }: { params: Promise<{ id: string }> }) => route(async () => {
  const user = await requireUser();
  const first = await trackOrder(user, (await params).id); // a 404 here if the order is not theirs
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let last: OrderStatus | undefined;
      let order = first;
      while (!request.signal.aborted) {
        if (order.status !== last) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
          last = order.status;
        }
        if (last === "DELIVERED" || last === "CANCELLED") break;
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        order = await trackOrder(user, first.order_id);
      }
      if (!request.signal.aborted) controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" } });
});
