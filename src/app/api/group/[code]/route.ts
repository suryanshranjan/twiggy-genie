import { z } from "zod";
import { addAsGuest } from "@/commerce/groups";
import { requireUser, route } from "@/lib/http";
import { limit } from "@/lib/rate-limit";

const body = z.object({ dish_id: z.string().max(100) });

/** A guest adds one dish to the shared cart. */
export const POST = (request: Request, { params }: { params: Promise<{ code: string }> }) => route(async () => {
  const guest = await requireUser();
  await limit("groupAddsPerUser", guest.id);
  return addAsGuest(guest, (await params).code, body.parse(await request.json()).dish_id);
});
