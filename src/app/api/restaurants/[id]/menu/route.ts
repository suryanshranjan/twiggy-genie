import { getMenu } from "@/commerce/catalog";
import { requireUser, route } from "@/lib/http";

export const GET = (_: Request, { params }: { params: Promise<{ id: string }> }) =>
  route(async () => getMenu(await requireUser(), (await params).id));
