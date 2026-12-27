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

/** Everyday words mapped to dataset labels, in the singular. "nut" alone is unclear, so it blocks both kinds. */
export const ALLERGEN_WORDS: Record<string, string[]> = {
  milk: ["dairy"], lactose: ["dairy"], casein: ["dairy"], whey: ["dairy"], cheese: ["dairy"], paneer: ["dairy"], butter: ["dairy"],
  ghee: ["dairy"], curd: ["dairy"], yogurt: ["dairy"], yoghurt: ["dairy"], cream: ["dairy"],
  groundnut: ["peanut"], "ground nut": ["peanut"], "pea nut": ["peanut"], moongphali: ["peanut"], mungfali: ["peanut"], "peanut butter": ["peanut"],
  nut: ["peanut", "tree_nut"], "tree nut": ["tree_nut"], treenut: ["tree_nut"], cashew: ["tree_nut"], kaju: ["tree_nut"], almond: ["tree_nut"],
  badam: ["tree_nut"], walnut: ["tree_nut"], pistachio: ["tree_nut"], pista: ["tree_nut"], hazelnut: ["tree_nut"], pecan: ["tree_nut"],
  macadamia: ["tree_nut"],
  wheat: ["gluten"], maida: ["gluten"], barley: ["gluten"], rye: ["gluten"], bread: ["gluten"], celiac: ["gluten"], coeliac: ["gluten"],
  soya: ["soy"], soybean: ["soy"], tofu: ["soy"],
  "shell fish": ["shellfish"], crustacean: ["shellfish"], prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"],
  seafood: ["shellfish", "fish"], "sea food": ["shellfish", "fish"],
  fish: ["fish"], // not labelled in the dataset, so it is matched by dish name
  anda: ["egg"],
  "coconut milk": ["coconut"], "almond milk": ["tree_nut"], "soy milk": ["soy"],
};
/** Words around an allergen that say nothing about which one it is, as in "severe peanut allergy" or "none". */
const NOISE = new Set(["allergy", "allergie", "allergic", "allergen", "intolerance", "intolerant", "free", "product", "no", "any", "all", "to", "severe",
  "mild", "none", "nil", "na", "n", "a", "i", "am", "have",
  "sauce", "white", "yolk", "powder", "flour", "oil", "item", "based", "containing", "the", "of", "like", "such", "as", "in", "with", "my", "is"]);

const singular = (word: string) => (word.length > 3 ? word.replace(/(?<=nut|fish)es$|(?<!s)s$/, "") : word);

/**
 * Turns what people type into dataset labels. Every word is looked at, not only the whole phrase: "shell fish",
 * "peanut allergy" and "cashew nuts" must all block. Words we do not know are kept, so they can be matched by dish name.
 */
export function normaliseAllergens(phrases: string[]): string[] {
  const parts = phrases.flatMap((phrase) => phrase.toLowerCase().replace(/[_-]+/g, " ").split(/[^\p{L}\p{N} ]+|\b(?:and|or)\b/u));
  return [...new Set(parts.flatMap(labelsIn))].sort();
}

function labelsIn(part: string): string[] {
  const words = part.split(" ").filter(Boolean).map(singular).filter((w) => !NOISE.has(w));
  const labels: string[] = [];
  let unknown: string[] = [];
  let afterNut = false; // in "cashew nut" the second word adds nothing
  const keepUnknown = () => { if (unknown.length) labels.push(unknown.join("_")); unknown = []; };
  for (let i = 0; i < words.length; i++) {
    const pair = ALLERGEN_WORDS[`${words[i]} ${words[i + 1]}`];
    const known = pair ?? (TRACKED_ALLERGENS.includes(words[i]) ? [words[i]] : ALLERGEN_WORDS[words[i]]);
    if (!known) { unknown.push(words[i]); afterNut = false; continue; }
    if (words[i] === "nut") unknown = []; // "brazil nut" is a nut we have no name for
    keepUnknown();
    if (!(words[i] === "nut" && afterNut)) labels.push(...known);
    afterNut = known.includes("tree_nut") || known.includes("peanut");
    if (pair) i++;
  }
  keepUnknown();
  return labels;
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
