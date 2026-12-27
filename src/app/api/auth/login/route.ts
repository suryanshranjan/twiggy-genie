import { z } from "zod";
import { isTestLogin } from "@/commerce/demo-accounts";
import { logIn } from "@/commerce/users";
import { route, startSession } from "@/lib/http";
import { addressOf, limit } from "@/lib/rate-limit";

const body = z.object({ email: z.string().max(200), password: z.string().max(200) });

export const POST = (request: Request) => route(async () => {
  const { email, password } = body.parse(await request.json());
  const address = addressOf(request);
  if (isTestLogin(email, password)) await limit("testLoginPerAddress", address);
  else {
    await limit("loginPerAddress", address);
    await limit("loginPerEmail", `${address} ${email.trim().toLowerCase()}`);
  }
  const user = await logIn(email, password);
  await startSession(user.id);
  return { user };
});
