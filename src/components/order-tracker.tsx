"use client";

import { useEffect, useState } from "react";
import type { Order } from "@/commerce/orders";

const STAGES = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Cooking", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered" };

/** Follows one order live. The server pushes a message each time the status changes. */
export function OrderTracker({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<Order>();

  useEffect(() => {
    const events = new EventSource(`/api/orders/${orderId}/events`);
    events.onmessage = ({ data }) => {
      const next: Order = JSON.parse(data);
      setOrder(next);
      if (next.status === "DELIVERED" || next.status === "CANCELLED") events.close();
    };
    return () => events.close();
  }, [orderId]);

  if (!order) return <p className="note">Loading order {orderId}…</p>;
  const reached = Object.keys(STAGES).indexOf(order.status);
  return (
    <div className="tracker" aria-live="polite">
      <p><strong>{order.order_id}</strong> from {order.restaurant}, ₹{order.total}</p>
      {order.status === "CANCELLED" ? <p className="problem">Cancelled</p> : (
        <ol>
          {Object.entries(STAGES).map(([status, label], i) => (
            <li key={status} className={i <= reached ? "reached" : ""} aria-current={i === reached ? "step" : undefined}>{label}</li>
          ))}
        </ol>
      )}
    </div>
  );
}
