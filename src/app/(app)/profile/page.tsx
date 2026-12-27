import type { Metadata } from "next";
import { AccessToken, LogOut, ProfileForm } from "@/components/profile";
import { currentUser } from "@/lib/http";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) return null;
  const isTestAccount = user.email.endsWith("@demo.invalid");
  return (
    <div className="page profile">
      <div>
        <h1>Your profile</h1>
        <p className="note">{user.name} · {isTestAccount ? "Test account, private to this login" : user.email}</p>
      </div>
      <section aria-labelledby="food">
        <div><h2 id="food">Food and delivery</h2><p className="note">Every search and order follows these, in the chat, on the menus and in other assistants.</p></div>
        <ProfileForm user={user} />
      </section>
      <section aria-labelledby="assistants">
        <div><h2 id="assistants">Other assistants</h2><p className="note">Order from Cursor or any other MCP client.</p></div>
        <AccessToken />
      </section>
      <section aria-labelledby="account">
        <h2 id="account">Account</h2>
        <LogOut />
      </section>
    </div>
  );
}
