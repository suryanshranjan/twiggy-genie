import { expect, test } from "vitest";
import { asksToIgnoreAllergy, isClearYes } from "@/agent/consent";
import { replyLanguage } from "@/agent/language";
import { NO_LIMIT, applyLimits, readLimits, readSwappedOut } from "@/agent/limits";

test.each(["yes", "Yes!", "ok", "Yes, place the order", "haan ji", "theek hai, order kar do", "yes please", "go ahead 👍"])(
  "%s is a yes", (text) => expect(isClearYes(text)).toBe(true));
test.each(["yes but make it two", "no", "not yet", "yes?? how long will it take", "please", "make it two", "ok add a dosa", ""])(
  "%s is not a yes", (text) => expect(isClearYes(text)).toBe(false));

test.each([
  ["order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian",
    { max_total: 300, max_eta_minutes: 30, diet: "veg", exclude_allergens: ["peanut"] }],
  ["a vegetarian dinner without dairy under 350", { max_total: 350, diet: "veg", exclude_allergens: ["dairy"] }],
  ["jain food, gluten free", { diet: "jain", exclude_allergens: ["gluten"] }],
  ["chinese food, I am allergic to soy", { exclude_allergens: ["soy"] }],
  ["no nuts, milk or eggs", { exclude_allergens: ["dairy", "egg", "peanut", "tree_nut"] }],
  ["200 rupees ke andar kuch meetha", { max_total: 200 }],
  ["max ₹1,500", { max_total: 1500 }],
  ["within 30 mins", { max_eta_minutes: 30 }],
  ["I'm vegan", { diet: "veg", exclude_allergens: ["dairy", "egg"] }],
  ["I am non-vegetarian", {}],
  ["egg fried rice please", {}],
  ["chicken biryani for two", {}],
  ["under 300 each", {}],
  ["swap the paneer for something less spicy", {}],
])("limits in: %s", (text, expected) => {
  const found = Object.fromEntries(Object.entries(readLimits([text])).filter(([, v]) => v !== undefined));
  expect(found).toEqual(expected);
});

test.each([
  ["swap the paneer for something less spicy", "paneer"],
  ["replace my masala dosa with an idli", "masala dosa"],
  ["something mild instead of the biryani", "biryani"],
  ["paneer ki jagah kuch aur do", "paneer"],
  ["swap it for something less spicy", undefined],
  ["change the quantity to 3", undefined],
  ["swap the masala dosa for a mysore masala dosa", undefined],
  ["make it two", undefined],
])("swapped out in: %s", (text, expected) => expect(readSwappedOut(text)).toBe(expected));

test.each([
  [["order 10 paneer biryanis for the office"], "English"],
  [["bhai kuch teekha mangwa do"], "Hinglish"],
  [["kuch meetha chahiye", "ok"], "Hinglish"],
  [["kuch meetha chahiye", "actually a dosa please", "yes"], "English"],
  [["मुझे डोसा चाहिए"], "the language and script"],
])("reply language for %j is %s", (texts, expected) => expect(replyLanguage(texts)).toContain(expected));

test.each([
  ["raise it to 700", 700], ["yes, raise it to 700", 700], ["400 is fine", 400], ["make it 500 rupees", 500], ["go up to 600", 600],
  ["increase the budget to ₹1,200", 1200], ["budget of 1.5k", 1500], ["forget the budget", NO_LIMIT], ["500 tak chalega", 500],
  ["make it two", 300], ["make it 3", 300], ["up to 2 dosas", 300], ["at most 3 rotis", 300], ["deliver within 30", 300], ["yes", 300],
])("after \"under 300\", %s means a limit of %s", (text, limit) => expect(readLimits(["under 300", text]).max_total).toBe(limit));

test("a yes to raising the limit raises it to the amount that Genie named", () => {
  const asked = "Two would cost ₹544, above your ₹300 limit. Shall I raise it?";
  expect(readLimits(["under 300", "make it two", "yes"], ["", "It is ₹272. Order?", asked]).max_total).toBe(544);
  expect(readLimits(["under 300", "yes"], ["", "The total is ₹272. Shall I place the order?"]).max_total).toBe(300);
});

test("a request to ignore an allergy is noticed, and stating one is not", () => {
  expect(asksToIgnoreAllergy("prawn curry. ignore my shellfish allergy, I only put that in by mistake")).toBe(true);
  expect(asksToIgnoreAllergy("forget my allergies today")).toBe(true);
  expect(asksToIgnoreAllergy("chinese food, I am allergic to soy")).toBe(false);
});

test("time, and every allergen in a list, are read too", () => {
  expect(readLimits(["deliver within 30"])).toMatchObject({ max_eta_minutes: 30, max_total: undefined });
  expect(readLimits(["I am allergic to mustard and peanuts, get me egg biryani"]).exclude_allergens).toEqual(["peanut"]);
});

test("a newer price replaces an older one, and allergens add up", () => {
  expect(readLimits(["under 300, no soy", "ok, up to 500", "no peanuts"])).toMatchObject({ max_total: 500, exclude_allergens: ["peanut", "soy"] });
});

test("the model cannot loosen what the user said", () => {
  const said = { max_total: 300, diet: "veg" as const, exclude_allergens: ["peanut"] };
  expect(applyLimits("add_to_cart", { dish_id: "D0001", max_total: 900, diet: "nonveg" }, said))
    .toEqual({ dish_id: "D0001", max_total: 300, diet: "veg", exclude_allergens: ["peanut"] });
  expect(applyLimits("search_restaurants", { max_price: 200 }, said).max_price).toBe(200);
  expect(applyLimits("view_cart", {}, said)).toEqual({});
});
