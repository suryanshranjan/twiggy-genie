import { expect, test } from "vitest";
import { isClearYes } from "@/agent/consent";
import { replyLanguage } from "@/agent/language";
import { applyLimits, readLimits, readSwappedOut } from "@/agent/limits";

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
