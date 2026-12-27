import { cookies } from "next/headers";
import { revokeToken } from "@/commerce/users";
import { SESSION_COOKIE, route } from "@/lib/http";

export const POST = () => route(async () => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await revokeToken(token);
  jar.delete(SESSION_COOKIE);
  return { ok: true };
});
