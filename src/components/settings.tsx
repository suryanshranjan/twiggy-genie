"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { User } from "@/commerce/users";
import { api } from "@/lib/client";
import { ProfileFields, readProfile } from "./profile-fields";

export function Settings({ user, onClose }: { user: User; onClose: () => void }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [config, setConfig] = useState("");

  async function attempt(work: () => Promise<void>) {
    setMessage("");
    try { await work(); } catch (problem) { setMessage((problem as Error).message); }
  }

  const save = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const profile = readProfile(new FormData(event.currentTarget));
    attempt(async () => { await api("/api/me", "PUT", profile); router.refresh(); onClose(); });
  };
  const connect = () => attempt(async () => {
    const { token } = await api<{ token: string }>("/api/token", "POST");
    setConfig(JSON.stringify({ mcpServers: { twiggy: { url: `${location.origin}/mcp`, headers: { Authorization: `Bearer ${token}` } } } }, null, 2));
  });

  return (
    <dialog ref={(el) => { if (el && !el.open) el.showModal(); }} onClose={onClose} aria-labelledby="settings-title">
      <header><h2 id="settings-title">Your profile</h2><button onClick={onClose}>Close</button></header>
      <form onSubmit={save}>
        <ProfileFields user={user} />
        {message && <p className="problem" role="alert">{message}</p>}
        <button className="primary">Save profile</button>
      </form>
      <section>
        <h3>Use Twiggy in another assistant</h3>
        <p>Paste this into Cursor or any other MCP client. The token acts as you, so keep it private. A new token replaces the last one.</p>
        {config ? <pre>{config}</pre> : <button onClick={connect}>Create an access token</button>}
      </section>
      <button onClick={() => attempt(async () => { await api("/api/auth/logout", "POST"); router.refresh(); })}>Log out</button>
    </dialog>
  );
}
