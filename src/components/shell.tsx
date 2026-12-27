"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { User } from "@/commerce/users";
import { CartProvider } from "./cart-context";
import { CartPanel } from "./cart-panel";
import { Settings } from "./settings";

const PAGES = [["/", "Genie"], ["/restaurants", "Restaurants"], ["/orders", "Orders"]] as const;

/** The frame around every page: header, navigation and cart. */
export function Shell({ user, children }: { user: User; children: React.ReactNode }) {
  const path = usePathname();
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <CartProvider>
      <div className="app">
        <header className="top">
          <Link href="/" className="brand">Twiggy</Link>
          <nav aria-label="Main">
            {PAGES.map(([href, label]) => (
              <Link key={href} href={href} aria-current={(href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined}>{label}</Link>
            ))}
          </nav>
          <span className="address">Deliver to {user.address}</span>
          <button onClick={() => setSettingsOpen(true)} aria-label={`${user.name}, open profile`}>{user.name}</button>
        </header>
        <main>{children}</main>
        <aside className="cart" aria-label="Cart"><CartPanel /></aside>
        {settingsOpen && <Settings user={user} onClose={() => setSettingsOpen(false)} />}
      </div>
    </CartProvider>
  );
}
