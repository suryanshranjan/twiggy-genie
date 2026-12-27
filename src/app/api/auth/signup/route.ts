import { z } from "zod";
import { signUp } from "@/commerce/users";
import { profileSchema, route, startSession } from "@/lib/http";
import { addressOf, limit } from "@/lib/rate-limit";

const body = z.object({
  email: z.email().max(200), name: z.string().trim().min(1).max(80), password: z.string().min(8).max(200), profile: profileSchema,
});

export const POST = (request: Request) => route(async () => {
  const { email, name, password, profile } = body.parse(await request.json());
  await limit("signUpPerAddress", addressOf(request));
  const user = await signUp(email, name, password, profile);
  await startSession(user.id);
  return { user };
});
