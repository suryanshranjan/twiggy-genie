import { updateProfile } from "@/commerce/users";
import { profileSchema, requireUser, route } from "@/lib/http";

export const GET = () => route(async () => ({ user: await requireUser() }));

export const PUT = (request: Request) => route(async () => {
  const user = await requireUser();
  return { user: await updateProfile(user.id, profileSchema.parse(await request.json())) };
});
