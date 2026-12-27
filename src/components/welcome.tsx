"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { DietMark } from "./bill";
import { ProfileFields, readProfile } from "./profile-fields";

/** Created by npm run db:seed. The password is public: it is in the README. */
const TEST_ACCOUNTS = [
  { name: "Asha", email: "asha@twiggy.test", diet: "veg", about: "Veg, no peanut, Bengaluru" },
  { name: "Rohan", email: "rohan@twiggy.test", diet: "nonveg", about: "Non-veg, no shellfish, Mumbai" },
  { name: "Jinal", email: "jinal@twiggy.test", diet: "veg", about: "Jain, Pune" },
];

export function Welcome() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function enter(path: string, body: object) {
    setBusy(true);
    setError("");
    try {
      await api(path, "POST", body);
      router.refresh();
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const login = { email: form.get("email"), password: form.get("password") };
    if (mode === "login") enter("/api/auth/login", login);
    else enter("/api/auth/signup", { ...login, name: form.get("name"), profile: readProfile(form) });
  }

  return (
    <main className="welcome">
      <p className="brand">Twiggy <span>Genie</span></p>
      <p>Order food by chat. Genie finds dishes that suit your diet, fills your cart, and orders only after you say yes.</p>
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
      {mode === "login" && (
        <section aria-labelledby="test-accounts">
          <h2 id="test-accounts">Or use a test account</h2>
          <ul>
            {TEST_ACCOUNTS.map(({ name, email, diet, about }) => (
              <li key={email}>
                <button disabled={busy} onClick={() => enter("/api/auth/login", { email, password: "twiggy-demo" })}>
                  <DietMark type={diet} /><strong>{name}</strong><span>{about}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
