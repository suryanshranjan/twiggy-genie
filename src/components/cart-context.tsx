"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client";
import type { CartView } from "./bill";

interface CartState {
  cart?: CartView;
  refresh: () => Promise<void>;
  /** Changes the cart. Rejects with an ApiError if a rule refuses it. */
  change: (item: { dish_id: string; quantity: number; mode: "add" | "set"; replace_cart?: boolean }) => Promise<void>;
}
const CartContext = createContext<CartState | null>(null);

/** One copy of the cart for the whole app, so the chat, the menus and the panel always agree. */
export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<CartView>();
  const refresh = useCallback(() => api<CartView>("/api/cart").then(setCart, () => {}), []);
  const change = useCallback<CartState["change"]>(async (item) => setCart(await api<CartView>("/api/cart", "POST", item)), []);
  useEffect(() => { refresh(); }, [refresh]);
  const value = useMemo(() => ({ cart, refresh, change }), [cart, refresh, change]);
  return <CartContext value={value}>{children}</CartContext>;
}

export function useCart(): CartState {
  const state = useContext(CartContext);
  if (!state) throw new Error("useCart needs a CartProvider above it");
  return state;
}
