"use client";

import type { viewCart } from "@/commerce/cart";

export type CartView = Awaited<ReturnType<typeof viewCart>>;

/** The square-and-dot mark that Indian law requires on packaged food. */
export function DietMark({ type }: { type: string }) {
  const label = { veg: "Veg", egg: "Contains egg", nonveg: "Non-veg" }[type] ?? type;
  return <span className={`mark ${type}`} role="img" aria-label={label} title={label} />;
}

interface Props { cart: CartView; address?: string; onQuantity?: (dishId: string, quantity: number) => void; busy?: boolean; children?: React.ReactNode }

/** A restaurant bill. It is used for the live cart and for the preview inside the chat. */
export function Bill({ cart, address, onQuantity, busy, children }: Props) {
  if (cart.items.length === 0) {
    return <div className="bill empty"><p>Your cart is empty.</p><p>Ask Genie for something, or add a dish from a restaurant.</p></div>;
  }
  return (
    <div className="bill">
      <h3>{cart.restaurant?.name}</h3>
      <ul>
        {cart.items.map((item) => (
          <li key={item.dish_id}>
            <DietMark type={item.veg_type} />
            <span className="dish">{item.name}<small>₹{item.unit_price}</small></span>
            {onQuantity ? (
              <span className="stepper">
                <button disabled={busy} onClick={() => onQuantity(item.dish_id, item.quantity - 1)} aria-label={`One less ${item.name}`}>−</button>
                {item.quantity}
                <button disabled={busy || item.quantity >= 50} onClick={() => onQuantity(item.dish_id, item.quantity + 1)} aria-label={`One more ${item.name}`}>+</button>
              </span>
            ) : <span className="quantity">× {item.quantity}</span>}
            <span className="amount">₹{item.line_total}</span>
          </li>
        ))}
      </ul>
      <p className="total"><span>Total</span><span>₹{cart.total}</span></p>
      <p className="note">About {cart.eta_minutes} min{address && <> to {address}</>}</p>
      {cart.warnings.map((w) => <p key={w} className="problem">{w}</p>)}
      {children}
    </div>
  );
}
