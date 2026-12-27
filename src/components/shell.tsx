"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import type { User } from "@/commerce/users";
import { CartProvider } from "./cart-context";
import { CartPanel } from "./cart-panel";

const PAGES = [["/", "Genie"], ["/restaurants", "Restaurants"], ["/orders", "Orders"], ["/profile", "Profile"]] as const;

/** Reacts to a tap at once, also when the page itself needs a second to arrive. */
function Tab({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return <span className={pending ? "opening" : undefined}>{label}</span>;
}

/** The frame around every page: header, navigation and cart. */
export function Shell({ user, children }: { user: User; children: React.ReactNode }) {
  const path = usePathname();
  return (
    <CartProvider>
      <div className="app">
        <header className="top">
          <Link href="/" className="brand">Twiggy</Link>
          <nav aria-label="Main">
            {PAGES.map(([href, label]) => (
              <Link key={href} href={href} aria-current={(href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined}><Tab label={label} /></Link>
            ))}
          </nav>
          <Link href="/profile" className="address" title="Change your address">Deliver to {user.address}</Link>
        </header>
        <main>{children}</main>
        <aside className="cart" aria-label="Cart"><CartPanel /></aside>
      </div>
    </CartProvider>
  );
}
