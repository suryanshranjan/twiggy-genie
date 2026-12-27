import { z } from "zod";
import { logIn } from "@/commerce/users";
import { route, startSession } from "@/lib/http";

const body = z.object({ email: z.string().max(200), password: z.string().max(200) });

export const POST = (request: Request) => route(async () => {
  const { email, password } = body.parse(await request.json());
  const user = await logIn(email, password);
  await startSession(user.id);
  return { user };
});
