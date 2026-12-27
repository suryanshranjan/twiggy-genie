import Link from "next/link";
import { notFound } from "next/navigation";
import { getMenu } from "@/commerce/catalog";
import { CommerceError } from "@/commerce/errors";
import { AddButton } from "@/components/add-button";
import { DietMark } from "@/components/bill";
import { currentUser } from "@/lib/http";

const SPICE = ["Not spicy", "Mild", "Mild", "Medium", "Hot", "Very hot"];

export default async function MenuPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return null;
  const { restaurant, dishes, warnings } = await getMenu(user, (await params).id).catch((error) => {
    if (error instanceof CommerceError) notFound();
    throw error;
  });
  const canOrder = restaurant.is_open && restaurant.delivers_to_user;
  const sorted = dishes.toSorted((a, b) => Number(b.orderable) - Number(a.orderable) || b.rating - a.rating);

  return (
    <div className="page">
      <p><Link href="/restaurants">All restaurants</Link></p>
      <h1>{restaurant.name}</h1>
      <p className="note">{restaurant.cuisine} · {restaurant.rating.toFixed(1)} rating · {restaurant.city}</p>
      {!canOrder && <p className="problem">{restaurant.is_open ? `This restaurant does not deliver to ${user.city}.` : "This restaurant is closed and is not taking orders."}</p>}
      {warnings.map((w) => <p key={w} className="problem">{w}</p>)}
      <ul className="rows">
        {sorted.map((d) => (
          <li key={d.dish_id} className={d.orderable ? "menu-row" : "menu-row blocked"}>
            <DietMark type={d.veg_type} />
            <span>
              <strong>{d.name}</strong>
              <small>{(canOrder && d.blocked_reason) || `${SPICE[d.spice_level]} · ${restaurant.delivers_to_user ? `${d.eta_minutes} min · ` : ""}${d.allergens.length ? `Contains ${d.allergens.join(", ").replace(/_/g, " ")}` : "No listed allergens"}`}</small>
            </span>
            <span className="amount">₹{d.price}</span>
            {canOrder && d.orderable ? <AddButton dishId={d.dish_id} name={d.name} /> : <span />}
          </li>
        ))}
      </ul>
    </div>
  );
}
