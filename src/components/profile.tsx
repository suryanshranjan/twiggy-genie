"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { User } from "@/commerce/users";
import { api } from "@/lib/client";
import { useCart } from "./cart-context";
import { ProfileFields, readProfile } from "./profile-fields";

/** Runs a request and keeps what the page needs to show: whether it is running, and what went wrong. */
function useRequest() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try { await work(); } catch (error) { setProblem((error as Error).message); }
    setBusy(false);
  }
  return { busy, run, message: problem && <p className="problem" role="alert">{problem}</p> };
}

export function ProfileForm({ user }: { user: User }) {
  const router = useRouter();
  const { refresh: refreshCart } = useCart();
  const { busy, run, message } = useRequest();
  const [saved, setSaved] = useState(false);

  const save = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const profile = readProfile(new FormData(event.currentTarget));
    run(async () => {
      await api("/api/me", "PUT", profile);
      setSaved(true);
      router.refresh();
      await refreshCart(); // delivery time and warnings depend on the profile
    });
  };
  return (
    <form onSubmit={save} onChange={() => setSaved(false)}>
      <ProfileFields user={user} />
      {message}
      <div className="save"><button className="primary" disabled={busy}>Save profile</button>{saved && <span role="status">Saved</span>}</div>
    </form>
  );
}

export function AccessToken() {
  const { busy, run, message } = useRequest();
  const [config, setConfig] = useState("");
  const create = () => run(async () => {
    const { token } = await api<{ token: string }>("/api/token", "POST");
    setConfig(JSON.stringify({ mcpServers: { twiggy: { url: `${location.origin}/mcp`, headers: { Authorization: `Bearer ${token}` } } } }, null, 2));
  });
  return (
    <div>
      <p>The token acts as you, so keep it private. A new token replaces the last one.</p>
      {config && <><p>Paste this into the client&apos;s MCP settings. It is shown only once.</p><pre>{config}</pre></>}
      {message}
      <button disabled={busy} onClick={create}>{config ? "Replace the token" : "Create an access token"}</button>
    </div>
  );
}

export function LogOut() {
  const router = useRouter();
  const { busy, run, message } = useRequest();
  const logOut = () => run(async () => { await api("/api/auth/logout", "POST"); router.push("/"); router.refresh(); });
  return <div>{message}<button disabled={busy} onClick={logOut}>Log out</button></div>;
}
