"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { placeOrder, previewOrder } from "@/commerce/orders";
import { api } from "@/lib/client";
import { Bill } from "./bill";
import { useCart } from "./cart-context";

type Preview = Awaited<ReturnType<typeof previewOrder>>;
type Placed = Awaited<ReturnType<typeof placeOrder>>;
interface Question { confirmationId: string; total: number; text: string }

/** The cart and a checkout that works without the chat. It follows the same preview and confirm steps as the MCP tools. */
export function CartPanel() {
  const router = useRouter();
  const { cart, change, refresh } = useCart();
  const [question, setQuestion] = useState<Question>();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setQuestion(undefined), [cart]); // a changed cart needs a new preview

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try { await work(); } catch (error) { setProblem((error as Error).message); }
    setBusy(false);
  }
  const review = () => attempt(async () => {
    const p = await api<Preview>("/api/orders/preview", "POST");
    setQuestion({ confirmationId: p.confirmation_id, total: p.total, text: `Deliver to ${p.delivery_address} in about ${p.eta_minutes} min?` });
  });
  const confirm = ({ confirmationId }: Question) => attempt(async () => {
    const result = await api<Placed>("/api/orders", "POST", { confirmation_id: confirmationId });
    if (result.status === "NEEDS_SECOND_CONFIRMATION") {
      return setQuestion({ confirmationId: result.confirmation_id, total: result.total, text: `${result.reasons.join(" ")} Order anyway?` });
    }
    await refresh();
    router.push("/orders");
    router.refresh();
  });

  if (!cart) return null;
  const full = cart.items.length > 0;
  return (
    <details ref={(el) => { if (el && matchMedia("(min-width: 60.01rem)").matches) el.open = true; }}>
      <summary>Your cart{full && <span>₹{cart.total}</span>}</summary>
      <Bill cart={cart} busy={busy} onQuantity={(dish_id, quantity) => attempt(() => change({ dish_id, quantity, mode: "set" }))} />
      {problem && <p className="problem" role="alert">{problem}</p>}
      {full && (question ? (
        <div className="checkout" role="group" aria-label="Confirm the order">
          <p>{question.text}</p>
          <button className="primary" disabled={busy} onClick={() => confirm(question)}>Place order, ₹{question.total}</button>
          <button disabled={busy} onClick={() => setQuestion(undefined)}>Not yet</button>
        </div>
      ) : <button className="primary" disabled={busy} onClick={review}>Check out</button>)}
    </details>
  );
}
