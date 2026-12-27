"use client";

import { useEffect, useState } from "react";
import type { Order } from "@/commerce/orders";
import { api } from "@/lib/client";

const STAGES = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Cooking", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered" };

const isOver = (order?: Order) => order?.status === "DELIVERED" || order?.status === "CANCELLED";

/** Follows one order live. The server pushes a message each time the status changes. */
export function OrderTracker({ orderId, initial }: { orderId: string; initial?: Order }) {
  const [order, setOrder] = useState(initial);
  const [problem, setProblem] = useState("");
  const over = isOver(order);

  useEffect(() => {
    if (over) return;
    const events = new EventSource(`/api/orders/${orderId}/events`);
    events.onmessage = ({ data }) => setOrder(JSON.parse(data));
    return () => events.close();
  }, [orderId, over]);

  const cancel = () => api<Order>(`/api/orders/${orderId}/cancel`, "POST").then(setOrder, (error: Error) => setProblem(error.message));

  if (!order) return <p className="note">Loading order {orderId}…</p>;
  const reached = Object.keys(STAGES).indexOf(order.status);
  return (
    <div className="tracker" aria-live="polite">
      <p className="order-head"><strong>{order.restaurant}</strong><span className="amount">₹{order.total}</span></p>
      <p className="note">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} · {order.order_id}</p>
      {order.status === "CANCELLED" ? <p className="problem">Cancelled</p> : (
        <ol>
          {Object.entries(STAGES).map(([status, label], i) => (
            <li key={status} className={i <= reached ? "reached" : ""} aria-current={i === reached ? "step" : undefined}>{label}</li>
          ))}
        </ol>
      )}
      {order.can_cancel && !problem && <button onClick={cancel}>Cancel order</button>}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </div>
  );
}
