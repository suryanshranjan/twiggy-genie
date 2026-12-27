"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { viewGroup } from "@/commerce/groups";
import { api } from "@/lib/client";
import { useCart } from "./cart-context";

type Group = Awaited<ReturnType<typeof viewGroup>>;

/** The host's side of a group order, under the cart: a link to share, and who added what. */
export function GroupShare() {
  const { cart, refresh } = useCart();
  const [group, setGroup] = useState<Group>();
  const [message, setMessage] = useState("");
  const seen = useRef("");

  const show = useCallback((next: Group) => {
    setGroup(next);
    // Reload the cart only when a guest really added something, because a changed cart ends an open checkout.
    const now = JSON.stringify(next.added);
    if (seen.current && seen.current !== now) refresh();
    seen.current = now;
  }, [refresh]);
  const load = useCallback(() => api<Group>("/api/group").then(show, () => {}), [show]);
  useEffect(() => { load(); }, [load, cart]);
  useEffect(() => {
    if (!group?.code) return;
    const timer = setInterval(() => { if (!document.hidden) load(); }, 5000);
    return () => clearInterval(timer);
  }, [group?.code, load]);

  const change = (method: "POST" | "DELETE") => {
    setMessage("");
    api<Group>("/api/group", method).then(show, (error: Error) => setMessage(error.message));
  };
  if (!cart?.items.length || !group) return null;
  if (!group.code) {
    return <div className="group"><button onClick={() => change("POST")}>Order with friends</button>{message && <p className="problem">{message}</p>}</div>;
  }
  const link = `${location.origin}/group/${group.code}`;
  return (
    <section className="group" aria-label="Group order">
      <h3>Group order</h3>
      <p className="note">Friends with this link can add dishes. Only you can remove them and order.</p>
      <div className="share">
        <input readOnly value={link} aria-label="Link for friends" onFocus={(e) => e.target.select()} />
        <button onClick={() => navigator.clipboard.writeText(link).then(() => setMessage("Copied"), () => setMessage("Select the link and copy it."))}>Copy</button>
      </div>
      {message && <p className="note" role="status">{message}</p>}
      {group.added.length > 0 && <ul>{group.added.map((a) => <li key={a.guest + a.dish}>{a.guest} added {a.quantity} × {a.dish}</li>)}</ul>}
      <button onClick={() => change("DELETE")}>Stop sharing</button>
    </section>
  );
}
