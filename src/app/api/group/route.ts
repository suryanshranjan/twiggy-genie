import { closeGroup, openGroup, viewGroup } from "@/commerce/groups";
import { requireUser, route } from "@/lib/http";

// The host's side: see, open and close the shared link.
export const GET = () => route(async () => viewGroup(await requireUser()));
export const POST = () => route(async () => openGroup(await requireUser()));
export const DELETE = () => route(async () => closeGroup(await requireUser()));
