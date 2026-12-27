import { Shell } from "@/components/shell";
import { Welcome } from "@/components/welcome";
import { currentUser } from "@/lib/http";

/** Every page here needs an account. Pages also check for themselves, because a layout does not protect its children. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return user ? <Shell user={user}>{children}</Shell> : <Welcome />;
}
