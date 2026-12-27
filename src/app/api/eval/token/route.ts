import { createEvalUser, issueToken } from "@/commerce/users";
import { profileSchema, route } from "@/lib/http";

// Required by the brief: a fresh user with this profile, and a bearer token for /mcp.
const evalProfile = profileSchema.extend({ city: profileSchema.shape.city.default("Bengaluru") });

export const POST = (request: Request) => route(async () => {
  const user = await createEvalUser(evalProfile.parse(await request.json()));
  return { token: await issueToken(user.id, "mcp") };
});
