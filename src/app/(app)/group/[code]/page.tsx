import Link from "next/link";
import { CommerceError } from "@/commerce/errors";
import { joinGroup } from "@/commerce/groups";
import { DietMark } from "@/components/bill";
import { AddToGroup, KeepFresh } from "@/components/group-guest";
import { currentUser } from "@/lib/http";

/** What a guest sees after opening the link. */
export default async function GroupPage({ params }: { params: Promise<{ code: string }> }) {
  const guest = await currentUser();
  if (!guest) return null;
  const { code } = await params;
  const group = await joinGroup(guest, code).catch((error) => {
    if (error instanceof CommerceError) return error.message;
    throw error;
  });
  if (typeof group === "string") {
    return <div className="page"><h1>Group order</h1><p>{group}</p><p><Link href="/restaurants">See the restaurants</Link></p></div>;
  }
  return (
    <div className="page">
      <KeepFresh />
      <h1>{group.is_host ? "Your group order" : `${group.host}'s group order`}</h1>
      <p className="note">
        From {group.restaurant.name}. {group.is_host
          ? "This is what your friends see. You can change the cart and check out in your cart."
          : `Add what you want to eat. Only ${group.host} can remove dishes and place the order.`}
      </p>
      <section className="bill" aria-label="Shared cart">
        <ul>
          {group.items.map((i) => (
            <li key={i.dish_id}>
              <DietMark type={i.veg_type} />
              <span className="dish">{i.name}{names(i.name, group.added) && <small>{names(i.name, group.added)}</small>}</span>
              <span className="quantity">× {i.quantity}</span>
              <span className="amount">₹{i.line_total}</span>
            </li>
          ))}
        </ul>
        <p className="total"><span>Total</span><span>₹{group.total}</span></p>
      </section>
      {!group.is_host && (
        <>
          {group.warnings.map((w) => <p key={w} className="problem">{w}</p>)}
          <ul className="rows">
            {group.dishes.toSorted((a, b) => Number(b.orderable) - Number(a.orderable) || b.rating - a.rating).map((d) => (
              <li key={d.dish_id} className={d.orderable ? "menu-row" : "menu-row blocked"}>
                <DietMark type={d.veg_type} />
                <span>
                  <strong>{d.name}</strong>
                  <small>{d.blocked_reason ?? (d.allergens.length ? `Contains ${d.allergens.join(", ").replace(/_/g, " ")}` : "No listed allergens")}</small>
                </span>
                <span className="amount">₹{d.price}</span>
                {d.orderable ? <AddToGroup code={code} dishId={d.dish_id} name={d.name} /> : <span />}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

const names = (dish: string, added: { guest: string; dish: string; quantity: number }[]) =>
  added.filter((a) => a.dish === dish).map((a) => `${a.quantity} added by ${a.guest}`).join(", ");
