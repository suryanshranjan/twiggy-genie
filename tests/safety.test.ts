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

test.each([
  ["shell fish", "shellfish"], ["shell-fish", "shellfish"], ["crustaceans", "shellfish"], ["Shellfish allergy", "shellfish"],
  ["peanut allergy", "peanut"], ["ground nut", "peanut"], ["allergic to peanuts", "peanut"], ["peanut butter", "peanut"],
  ["cashew nuts", "tree_nut"], ["hazelnut", "tree_nut"], ["tree-nuts", "tree_nut"], ["TREE_NUT", "tree_nut"], ["pecans", "tree_nut"],
  ["dairy products", "dairy"], ["milk products", "dairy"], ["yogurt", "dairy"], ["lactose intolerant", "dairy"],
  ["gluten-free", "gluten"], ["wheat gluten", "gluten"], ["soy sauce", "soy"], ["soybeans", "soy"], ["egg whites", "egg"],
])("%s is understood as %s", (typed, label) => expect(normaliseAllergens([typed])).toEqual([label]));

test("no allergen in a mixed phrase is lost", () => {
  expect(normaliseAllergens(["peanut sesame"])).toEqual(["peanut", "sesame"]);
  expect(normaliseAllergens(["nut peanut"])).toEqual(["peanut", "tree_nut"]);
  expect(normaliseAllergens(["prawn crab egg"])).toEqual(["egg", "shellfish"]);
});

test("one text can hold several allergens, and unknown ones are kept", () => {
  expect(normaliseAllergens(["peanuts, shell fish and mustard"])).toEqual(["mustard", "peanut", "shellfish"]);
  expect(normaliseAllergens(["coconut"])).toEqual(["coconut"]);
  expect(normaliseAllergens(["brazil nuts"])).toEqual(["peanut", "tree_nut"]);
  expect(normaliseAllergens(["none", "N/A", " "])).toEqual([]);
});

test("normalising twice changes nothing, because stored labels are normalised again with each request", () => {
  const once = normaliseAllergens(["nuts", "seafood", "mustard seeds", "milk"]);
  expect(normaliseAllergens(once)).toEqual(once);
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
