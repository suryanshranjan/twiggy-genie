import type { Metadata } from "next";
import Link from "next/link";
import { cuisinesIn, search } from "@/commerce/catalog";
import { currentUser } from "@/lib/http";
import { searchFilters } from "@/lib/search-filters";

export const metadata: Metadata = { title: "Restaurants" };

const MINUTES = [30, 45, 60];
const PRICES = [150, 200, 300, 400];

export default async function RestaurantsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await currentUser();
  if (!user) return null;
  // An untouched field in the form arrives as an empty string.
  const chosen = Object.fromEntries(Object.entries(await searchParams).filter(([, value]) => value));
  const parsed = searchFilters.safeParse(chosen);
  const filters = parsed.success ? parsed.data : {};
  const [{ restaurants, hidden_for_safety }, cuisines] = await Promise.all([
    search(user, { ...filters, limit: 50 }), cuisinesIn(user.city),
  ]);
  const hidden = hidden_for_safety.by_allergen + hidden_for_safety.by_diet;

  return (
    <div className="page">
      <h1>Restaurants in {user.city}</h1>
      <form className="filters" key={JSON.stringify(chosen)}>
        <label className="wide">Dish or restaurant<input name="query" type="search" defaultValue={filters.query} placeholder="Masala dosa" maxLength={100} /></label>
        <label>Cuisine
          <select name="cuisine" defaultValue={filters.cuisine ?? ""}>
            <option value="">All</option>{cuisines.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Price
          <select name="max_price" defaultValue={filters.max_price ?? ""}>
            <option value="">Any</option>{PRICES.map((p) => <option key={p} value={p}>Up to ₹{p}</option>)}
          </select>
        </label>
        <label>Delivery
          <select name="max_eta_minutes" defaultValue={filters.max_eta_minutes ?? ""}>
            <option value="">Any time</option>{MINUTES.map((m) => <option key={m} value={m}>Within {m} min</option>)}
          </select>
        </label>
        <label>Sort by
          <select name="sort_by" defaultValue={filters.sort_by ?? "rating"}>
            <option value="rating">Rating</option><option value="eta">Fastest</option><option value="price">Lowest price</option>
          </select>
        </label>
        <button className="primary">Search</button>
      </form>
      {hidden > 0 && <p className="note">{hidden} dishes are left out because they do not fit your diet or allergies.</p>}
      {restaurants.length === 0 ? (
        <p>Nothing matches. <Link href="/restaurants">Clear the filters</Link></p>
      ) : (
        <ul className="rows">
          {restaurants.map((r) => (
            <li key={r.restaurant_id}>
              <Link href={`/restaurants/${r.restaurant_id}`}>
                <span><strong>{r.name}</strong><small>{r.cuisine} · {r.dishes.slice(0, 2).map((d) => d.name).join(", ")}</small></span>
                <span className="facts"><span>{r.rating.toFixed(1)} rating</span><span>{r.dishes[0].eta_minutes} min</span></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
