"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { ProfileFields, readProfile } from "./profile-fields";

export function Welcome() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const login = { email: form.get("email"), password: form.get("password") };
      if (mode === "login") await api("/api/auth/login", "POST", login);
      else await api("/api/auth/signup", "POST", { ...login, name: form.get("name"), profile: readProfile(form) });
      router.refresh();
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="welcome">
      <section>
        <p className="brand">Twiggy <span>Genie</span></p>
        <h1>Say what you feel like eating.</h1>
        <blockquote>“Something spicy under ₹300, here in 30 minutes. No peanuts, I’m vegetarian.”</blockquote>
        <p>Genie finds it, fills your cart and shows you the bill. Nothing is ordered until you say yes.</p>
      </section>
      <form onSubmit={submit}>
        <div className="tabs" role="group" aria-label="Log in or sign up">
          <button type="button" aria-pressed={mode === "login"} onClick={() => setMode("login")}>Log in</button>
          <button type="button" aria-pressed={mode === "signup"} onClick={() => setMode("signup")}>Create account</button>
        </div>
        {mode === "signup" && <label>Name<input name="name" required maxLength={80} autoComplete="name" /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password
          <input name="password" type="password" required minLength={mode === "signup" ? 8 : 1} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
        </label>
        {mode === "signup" && <ProfileFields />}
        {error && <p className="problem" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "One moment…" : mode === "login" ? "Log in" : "Create account"}</button>
      </form>
    </main>
  );
}
