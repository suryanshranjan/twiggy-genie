import { replaceMcpToken } from "@/commerce/users";
import { requireUser, route } from "@/lib/http";

// Creates an MCP token for the signed-in user. It is shown once; we keep only its hash.
export const POST = () => route(async () => ({ token: await replaceMcpToken((await requireUser()).id) }));
