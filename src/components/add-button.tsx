"use client";

import { useState } from "react";
import { ApiError } from "@/lib/client";
import { useCart } from "./cart-context";

export function AddButton({ dishId, name }: { dishId: string; name: string }) {
  const { cart, change } = useCart();
  const [problem, setProblem] = useState<{ text: string; canReplace: boolean }>();
  const [busy, setBusy] = useState(false);
  const inCart = cart?.items.find((i) => i.dish_id === dishId)?.quantity;

  async function add(replace_cart = false) {
    setBusy(true);
    setProblem(undefined);
    try { await change({ dish_id: dishId, quantity: 1, mode: "add", replace_cart }); }
    catch (error) {
      const canReplace = error instanceof ApiError && error.code === "DIFFERENT_RESTAURANT";
      setProblem({ canReplace, text: canReplace ? "Your cart has dishes from another restaurant." : (error as Error).message });
    }
    setBusy(false);
  }
  return (
    <>
      <button disabled={busy} onClick={() => add()} aria-label={`Add ${name} to the cart`}>{inCart ? `Add (${inCart})` : "Add"}</button>
      {problem && (
        <span className="row-problem" role="alert">
          {problem.text} {problem.canReplace && <button onClick={() => add(true)}>Start a new cart</button>}
        </span>
      )}
    </>
  );
}
