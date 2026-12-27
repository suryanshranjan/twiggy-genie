// Reads hard limits out of the user's own words with plain rules, so they hold even if the model forgets them.
import type { Limits } from "@/commerce/cart";
import { ALLERGEN_WORDS, TRACKED_ALLERGENS, combineRules, type Diet } from "@/commerce/safety";

const MONEY = [
  /(?:under|below|within|less than|not more than|at most|max(?:imum)?|up ?to|budget(?: is| of)?|limit(?: is| of)?)\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)(?!\s*(?:min|km|star|%|\d))/gi,
  /(?:₹|rs\.?\s*)?(\d[\d,]*)\s*(?:rupees|rs\.?|rupaye)?\s*(?:se kam|ke andar|ke under|tak\b|or less|max\b)/gi,
];
const PER_PERSON = /\b(each|per person|per head|per plate)\b/i;
const MINUTES = /(\d{1,3})\s*(?:min|mins|minute|minutes)\b/gi;

// "no cheese" is usually about taste, so these words block the whole allergen only when they are in the profile.
const TASTE_WORDS = new Set(["cheese", "paneer", "butter", "ghee", "curd", "yogurt", "yoghurt", "cream", "bread", "tofu"]);
const FOODS = [...TRACKED_ALLERGENS.map((a) => a.replace("_", "[ _-]?")), ...Object.keys(ALLERGEN_WORDS).filter((w) => !TASTE_WORDS.has(w))]
  .sort((a, b) => b.length - a.length).join("|");
const FOOD = `(?:${FOODS})s?`;
const AVOID = [
  new RegExp(`\\b(?:no|without|avoid|allergic to|allergy to|don'?t eat|can'?t eat|cannot eat)\\s+((?:any\\s+)?${FOOD}(?:(?:\\s*,\\s*|\\s+)(?:(?:and|or|&)\\s+)?${FOOD})*)\\b`, "gi"),
  new RegExp(`\\b(${FOOD})(?:[ -]free\\b| allergy\\b| se allergy\\b| ke bina\\b| mat\\b)`, "gi"),
];

const lastNumber = (text: string, patterns: RegExp[]) => {
  const hits = patterns.flatMap((p) => [...text.matchAll(p)]).sort((a, b) => a.index - b.index);
  return hits.length ? Number(hits[hits.length - 1][1].replace(/,/g, "")) : undefined;
};

function dietIn(text: string): Diet | undefined {
  if (/\bjain\b/i.test(text)) return "jain";
  if (/\bvegan\b/i.test(text)) return "veg";
  if (/(?<!non[ -]?)(?<!not )(?<!not a )\bvegetarian\b|\bpure veg\b|\b(?:i'?m|i am|we'?re|we are) (?:a )?veg\b/i.test(text)) return "veg";
  if (/\beggetarian\b/i.test(text)) return "eggetarian";
  return undefined;
}

/** Limits from the user's messages for the current order, oldest first. A newer price or time replaces an older one. */
export function readLimits(messages: string[]): Limits {
  let limits: Limits = {};
  for (const text of messages) {
    const avoid = AVOID.flatMap((p) => [...text.matchAll(p)].flatMap((m) => m[1].match(new RegExp(FOOD, "gi")) ?? []));
    if (/\bvegan\b/i.test(text)) avoid.push("dairy", "egg");
    limits = {
      max_total: (PER_PERSON.test(text) ? undefined : lastNumber(text, MONEY)) ?? limits.max_total,
      max_eta_minutes: lastNumber(text, [MINUTES]) ?? limits.max_eta_minutes,
      ...tighten(limits, { diet: dietIn(text), exclude_allergens: avoid }),
    };
  }
  return limits;
}

function tighten(a: Limits, b: Limits): Pick<Limits, "diet" | "exclude_allergens"> {
  const rules = combineRules({ diet: a.diet ?? "nonveg", allergens: a.exclude_allergens ?? [] }, b);
  return {
    diet: rules.diet === "nonveg" ? undefined : rules.diet,
    exclude_allergens: rules.allergens.length ? rules.allergens : undefined,
  };
}

const SWAP = [
  /\b(?:swap|replace|change|exchange)\s+(?:out\s+)?(?:the\s+|my\s+)?([a-z][a-z ]*?)\s+(?:for|with|to)\s+(.*)/i,
  /\binstead of\s+(?:the\s+|my\s+)?([a-z]+)(.*)/i,
  /\b([a-z]+)\s+(?:ki|ke) (?:jagah|badle)\s+(.*)/i,
];
const NOT_A_DISH = /^(?:it|this|that|them|one|order|cart|quantity|address|restaurant|dish|item)$/i;

/** "swap the paneer for something milder": the new dish must not be paneer again. Read from the newest message only. */
export function readSwappedOut(message: string): string | undefined {
  for (const pattern of SWAP) {
    const [, old, rest] = message.match(pattern) ?? [];
    if (!old || NOT_A_DISH.test(old)) continue;
    // "swap the masala dosa for a mysore masala dosa" asks for a similar dish, so nothing is ruled out.
    if (old.toLowerCase().split(" ").some((word) => rest.toLowerCase().includes(word))) return undefined;
    return old.toLowerCase();
  }
  return undefined;
}

/** What the user said always wins over what the model passed; the model can only add to it. */
export function applyLimits(tool: string, args: Record<string, unknown>, said: Limits, swappedOut?: string): Record<string, unknown> {
  if (tool !== "search_restaurants" && tool !== "add_to_cart") return args;
  const priceKey = tool === "search_restaurants" ? "max_price" : "max_total";
  const smaller = (a: unknown, b?: number) => (typeof a === "number" && b !== undefined ? Math.min(a, b) : (b ?? a));
  const merged = {
    ...args,
    ...tighten(args as Limits, said),
    ...(tool === "search_restaurants" && swappedOut && { without_words: swappedOut }),
    max_eta_minutes: smaller(args.max_eta_minutes, said.max_eta_minutes),
    [priceKey]: tool === "search_restaurants" ? smaller(args.max_price, said.max_total) : (said.max_total ?? args.max_total),
  };
  return Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined));
}
