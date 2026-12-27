import { expect, test } from "vitest";
import { combineRules, normaliseAllergens, whyUnsafe, type FoodFacts } from "@/commerce/safety";

const dish = (facts: Partial<FoodFacts>): FoodFacts => ({ name: "Dish", veg_type: "veg", jain_friendly: false, allergens: [], ...facts });

test.each([
  ["veg", { veg_type: "egg" }, false],
  ["veg", { veg_type: "veg" }, true],
  ["eggetarian", { veg_type: "egg" }, true],
  ["eggetarian", { veg_type: "nonveg" }, false],
  ["jain", { veg_type: "veg", jain_friendly: false }, false],
  ["jain", { veg_type: "veg", jain_friendly: true }, true],
  ["nonveg", { veg_type: "nonveg" }, true],
] as const)("%s diet and %o: allowed = %s", (diet, facts, allowed) => {
  expect(whyUnsafe(dish(facts), { diet, allergens: [] }) === null).toBe(allowed);
});

test("everyday allergen words become dataset labels", () => {
  expect(normaliseAllergens(["Peanuts", "tree nuts", "Milk", "eggs", "soya"])).toEqual(["dairy", "egg", "peanut", "soy", "tree_nut"]);
  expect(normaliseAllergens(["nuts"])).toEqual(["peanut", "tree_nut"]);
});

test("an allergen the dataset does not label is still caught by name", () => {
  expect(whyUnsafe(dish({ name: "Fish Fry" }), { diet: "nonveg", allergens: ["fish"] })?.code).toBe("ALLERGEN_BLOCKED");
});

test("a labelled allergen is matched by label, not by letters in the name", () => {
  expect(whyUnsafe(dish({ name: "Veggie Bowl" }), { diet: "veg", allergens: ["egg"] })).toBeNull();
});

test("a request can tighten the profile but never loosen it", () => {
  expect(combineRules({ diet: "veg", allergens: ["soy"] }, { diet: "nonveg" })).toEqual({ diet: "veg", allergens: ["soy"] });
  expect(combineRules({ diet: "nonveg", allergens: [] }, { diet: "jain", exclude_allergens: ["milk"] })).toEqual({ diet: "jain", allergens: ["dairy"] });
});
