import { createEvalUser, issueToken } from "@/commerce/users";
import { profileSchema, route } from "@/lib/http";
import { addressOf, limit } from "@/lib/rate-limit";

// Required by the brief: a fresh user with this profile, and a bearer token for /mcp.
const evalProfile = profileSchema.extend({ city: profileSchema.shape.city.default("Bengaluru") });

export const POST = (request: Request) => route(async () => {
  const profile = evalProfile.parse(await request.json());
  await limit("evalTokenPerAddress", addressOf(request));
  const user = await createEvalUser(profile);
  return { token: await issueToken(user.id, "mcp") };
});
