import { CITIES } from "@/commerce/places";
import { TRACKED_ALLERGENS } from "@/commerce/safety";
import type { User } from "@/commerce/users";

const DIET_LABELS = { veg: "Veg", jain: "Jain", eggetarian: "Veg + egg", nonveg: "Non-veg" };

/** The profile part of the sign-up and settings forms. */
export function ProfileFields({ user }: { user?: User }) {
  const otherAllergens = user?.allergens.filter((a) => !TRACKED_ALLERGENS.includes(a)).join(", ").replace(/_/g, " ");
  const area = user && CITIES[user.city]?.find((a) => a.lat === user.lat && a.lng === user.lng)?.area;
  const street = user && area && user.address.includes(area) ? user.address.slice(0, user.address.indexOf(area)).replace(/,\s*$/, "") : "";
  return (
    <>
      <fieldset>
        <legend>Diet</legend>
        <div className="choices">
          {Object.entries(DIET_LABELS).map(([value, label]) => (
            <label key={value}><input type="radio" name="diet" value={value} defaultChecked={(user?.diet ?? "veg") === value} />{label}</label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Allergies</legend>
        <div className="choices">
          {TRACKED_ALLERGENS.map((a) => (
            <label key={a}><input type="checkbox" name="allergens" value={a} defaultChecked={user?.allergens.includes(a)} /><span>{a.replace("_", " ")}</span></label>
          ))}
        </div>
        <input name="other_allergens" placeholder="Anything else, separated by commas" aria-label="Other allergies" defaultValue={otherAllergens} maxLength={120} />
      </fieldset>
      <div className="pair">
        <label>Deliver to
          <select name="place" defaultValue={user && area ? `${user.city}|${area}` : "Bengaluru|MG Road"}>
            {Object.entries(CITIES).map(([city, areas]) => (
              <optgroup key={city} label={city}>
                {areas.map((a) => <option key={a.area} value={`${city}|${a.area}`}>{a.area}, {city}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label>Usual budget (₹)
          <input name="budget" type="number" min={1} step={1} placeholder="No limit" defaultValue={user?.budget ?? ""} />
        </label>
      </div>
      <label>Flat and street
        <input name="address" maxLength={200} placeholder="12, 3rd Cross" autoComplete="street-address" defaultValue={street} />
      </label>
    </>
  );
}

export function readProfile(form: FormData) {
  const [city, area] = String(form.get("place")).split("|");
  return {
    diet: form.get("diet"),
    allergens: [...form.getAll("allergens").map(String), ...String(form.get("other_allergens") ?? "").split(",")].map((a) => a.trim()).filter(Boolean),
    city, area,
    address: String(form.get("address") ?? "") || undefined,
    budget: Number(form.get("budget")) || null,
  };
}
