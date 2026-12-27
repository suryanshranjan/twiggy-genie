// The two rules that must never break: diet and allergens. No I/O, so they are easy to test completely.
import { CommerceError } from "./errors";

/** Strictest first. Each diet may eat everything the diets before it may eat. */
export const DIETS = ["jain", "veg", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

/** What one order must respect: the profile, plus anything the user added for this order. */
export interface FoodRules {
  diet: Diet;
  allergens: string[];
}

export interface FoodFacts {
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
}

/** The allergens the dataset labels. */
export const TRACKED_ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

/** Everyday words mapped to dataset labels. "nuts" is unclear, so it blocks both kinds. */
export const ALLERGEN_WORDS: Record<string, string[]> = {
  milk: ["dairy"], lactose: ["dairy"], cheese: ["dairy"], paneer: ["dairy"], butter: ["dairy"], ghee: ["dairy"], curd: ["dairy"],
  groundnut: ["peanut"], moongphali: ["peanut"], mungfali: ["peanut"],
  nut: ["peanut", "tree_nut"], cashew: ["tree_nut"], almond: ["tree_nut"], walnut: ["tree_nut"],
  pistachio: ["tree_nut"], "tree nut": ["tree_nut"], treenut: ["tree_nut"],
  wheat: ["gluten"], maida: ["gluten"],
  soya: ["soy"], soybean: ["soy"],
  prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"],
  seafood: ["shellfish", "fish"],
  fish: ["fish"], // not labelled in the dataset, so it is matched by dish name
  anda: ["egg"],
};

export function normaliseAllergens(words: string[]): string[] {
  const labels = words.flatMap((raw) => {
    const word = raw.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
    if (!word) return [];
    const singular = word.replace(/s$/, "");
    const known = ALLERGEN_WORDS[word] ?? ALLERGEN_WORDS[singular];
    if (known) return known;
    const label = singular.replace(/ /g, "_");
    return [TRACKED_ALLERGENS.includes(label) ? label : word.replace(/ /g, "_")];
  });
  return [...new Set(labels)].sort();
}

/** Allergens the restaurants give us no data about. We must say so instead of implying a dish is safe. */
export const untrackedAllergens = (allergens: string[]) => allergens.filter((a) => !TRACKED_ALLERGENS.includes(a));

export const stricterDiet = (a: Diet, b: Diet = "nonveg"): Diet => (DIETS.indexOf(a) <= DIETS.indexOf(b) ? a : b);

/** Limits can only tighten the profile. Nothing said in a chat can loosen it. */
export function combineRules(profile: FoodRules, extra: { diet?: Diet; exclude_allergens?: string[] }): FoodRules {
  return {
    diet: stricterDiet(profile.diet, extra.diet),
    allergens: normaliseAllergens([...profile.allergens, ...(extra.exclude_allergens ?? [])]),
  };
}

function dietAllows(diet: Diet, dish: FoodFacts): boolean {
  switch (diet) {
    case "jain": return dish.veg_type === "veg" && dish.jain_friendly;
    case "veg": return dish.veg_type === "veg";
    case "eggetarian": return dish.veg_type !== "nonveg";
    case "nonveg": return true;
  }
}

/** Why this person must not be served this dish, or null if they may. */
export function whyUnsafe(dish: FoodFacts, rules: FoodRules): CommerceError | null {
  const name = dish.name.toLowerCase();
  // For allergens the dataset has no label for, the name is the only clue: "fish" blocks "Fish Fry".
  const hit = rules.allergens.find((a) =>
    TRACKED_ALLERGENS.includes(a) ? dish.allergens.includes(a) : name.includes(a.replace(/_/g, " ")));
  if (hit) {
    return new CommerceError("ALLERGEN_BLOCKED", `${dish.name} contains ${hit.replace(/_/g, " ")}, which you avoid.`);
  }
  if (!dietAllows(rules.diet, dish)) {
    return new CommerceError("DIET_BLOCKED", `${dish.name} does not fit your ${rules.diet} diet.`);
  }
  return null;
}
