// Reads hard limits out of the user's own words with plain rules, so they hold even if the model forgets them.
import type { Limits } from "@/commerce/cart";
import { isClearYes } from "./consent";
import { ALLERGEN_WORDS, TRACKED_ALLERGENS, combineRules, type Diet } from "@/commerce/safety";

/** Stands for "the user took the limit back". It has to be a number, because the cart keeps the last limit it was given. */
export const NO_LIMIT = 1_000_000;

const CURRENCY = String.raw`(?:₹|rs\.?|inr)?\s*`;
const AMOUNT = String.raw`(\d[\d,]*(?:\.\d+)?)\s*(k\b)?(?![\d,.]*\d|\s*(?:min|km|star|%|hour|hr))`;
const MONEY = [
  new RegExp(String.raw`(?:under|below|within|less than|(?:not|no) more than|at most|max(?:imum)?|up ?to|budget(?: is| of| to)?|limit(?: is| of| to)?)\s*${CURRENCY}${AMOUNT}`, "gi"),
  new RegExp(String.raw`(?:raise|increase|extend|stretch|go|make)\b(?: (?:it|that|this|the|my|budget|limit|price|max))*(?: up)?(?: to)?\s*${CURRENCY}${AMOUNT}`, "gi"),
  new RegExp(String.raw`${CURRENCY}${AMOUNT}\s*(?:rupees|rs\.?|rupaye)?\s*(?:se kam|ke andar|ke under|tak\b|or less|max\b|(?:is|are|would be|will be) (?:fine|ok|okay|good)|(?:chalega|theek hai))`, "gi"),
];
const SAYS_MONEY = /₹|\brs\b|\binr\b|rupee|rupaye|budget|limit|price/i;
const PER_PERSON = /\b(each|per person|per head|per plate)\b/i;
const NO_PRICE_LIMIT = /\b(?:forget|ignore|remove|drop|skip)(?: about)? (?:the |my )?(?:budget|limit|price)|\bno (?:budget|price limit|limit)\b|\b(?:any price|price (?:does not|doesn'?t|is not|isn'?t) (?:matter|an issue))/i;

const MINUTES = [
  /(\d{1,3})\s*(?:min|mins|minute|minutes)\b/gi,
  /\b(?:deliver\w*|arriv\w*|reach\w*|here|come\w*)\s+(?:it\s+|me\s+)?(?:within|in|under)\s+(\d{1,3})\b(?!\s*(?:hour|hr|₹|rs|rupee|k\b))/gi,
];
const NO_TIME_LIMIT = /\bno (?:hurry|rush|time limit)\b|\b(?:forget|ignore) (?:the )?time\b|\btime (?:does not|doesn'?t) matter\b/i;

// "no cheese" is usually about taste, so these words block the whole allergen only when they are in the profile.
const TASTE_WORDS = new Set(["cheese", "paneer", "butter", "ghee", "curd", "yogurt", "yoghurt", "cream", "bread", "tofu"]);
const FOODS = [...TRACKED_ALLERGENS.map((a) => a.replace("_", "[ _-]?")), ...Object.keys(ALLERGEN_WORDS).filter((w) => !TASTE_WORDS.has(w))]
  .sort((a, b) => b.length - a.length).join("|");
const FOOD = `(?:${FOODS})s?`;
const AVOID = [
  new RegExp(`\\b(?:no|without|avoid|allergic to|allergy to|don'?t eat|can'?t eat|cannot eat)\\s+((?:any\\s+)?${FOOD}(?:(?:\\s*,\\s*|\\s+)(?:(?:and|or|&)\\s+)?${FOOD})*)\\b`, "gi"),
  new RegExp(`\\b(${FOOD})(?:[ -]free\\b| allergy\\b| se allergy\\b| ke bina\\b| mat\\b)`, "gi"),
];

/** The last number that a pattern finds. */
const lastMatch = (text: string, patterns: RegExp[]) =>
  patterns.flatMap((p) => [...text.matchAll(p)]).sort((a, b) => a.index - b.index).at(-1);

function priceIn(text: string): number | undefined {
  if (NO_PRICE_LIMIT.test(text)) return NO_LIMIT;
  if (PER_PERSON.test(text)) return undefined;
  const withoutTimes = MINUTES.reduce((rest, p) => rest.replace(p, " "), text);
  const hit = lastMatch(withoutTimes, MONEY);
  if (!hit) return undefined;
  const amount = Number(hit[1].replace(/,/g, "")) * (hit[2] ? 1000 : 1);
  // "up to 2 dosas" and "make it 50" count dishes. A small number is money only if the user says so.
  return amount > 50 || SAYS_MONEY.test(text) ? amount : undefined;
}

function minutesIn(text: string): number | undefined {
  if (NO_TIME_LIMIT.test(text)) return NO_LIMIT;
  const hit = lastMatch(text, MINUTES);
  return hit && Number(hit[1]);
}

/** Genie asked "that is ₹544, above your ₹300 limit. Raise it?" and the user agreed: the new limit is the amount Genie named. */
function agreedPrice(text: string, reply: string, current?: number): number | undefined {
  const asked = /\b(raise|increase|above|over|exceeds?|higher)\b/i.test(reply) && reply.includes("?");
  const agreed = isClearYes(text) || /^(?:yes|ok|okay|sure|haan)\b.*\b(?:raise|increase|fine|go over)\b/i.test(text) || /\braise it\b/i.test(text);
  if (!current || !asked || !agreed) return undefined;
  const highest = Math.max(0, ...[...reply.matchAll(/₹\s*(\d[\d,]*)/g)].map((m) => Number(m[1].replace(/,/g, ""))));
  return highest > current ? highest : undefined;
}

function dietIn(text: string): Diet | undefined {
  if (/\bjain\b/i.test(text)) return "jain";
  if (/\bvegan\b/i.test(text)) return "veg";
  if (/(?<!non[ -]?)(?<!not )(?<!not a )\bvegetarian\b|\bpure veg\b|\b(?:i'?m|i am|we'?re|we are) (?:a )?veg\b/i.test(text)) return "veg";
  if (/\beggetarian\b/i.test(text)) return "eggetarian";
  return undefined;
}

/**
 * Limits from the user's messages for the current order, oldest first. A newer price or time replaces an older one.
 * `repliesBefore[i]` is what Genie said just before `messages[i]`, needed to understand a bare "yes".
 */
export function readLimits(messages: string[], repliesBefore: string[] = []): Limits {
  let limits: Limits = {};
  for (const [i, text] of messages.entries()) {
    const avoid = AVOID.flatMap((p) => [...text.matchAll(p)].flatMap((m) => m[1].match(new RegExp(FOOD, "gi")) ?? []));
    // "allergic to mustard and peanuts": look at the whole clause, not only at the first word.
    for (const [, clause] of text.matchAll(/\b(?:allergic|allergy) to ([^.;!?]*?)(?=[.;!?]|\b(?:but|so|order|get|give|want|please|find|show|send)\b|$)/gi)) {
      avoid.push(...(clause.match(new RegExp(`\\b${FOOD}\\b`, "gi")) ?? []));
    }
    if (/\bvegan\b/i.test(text)) avoid.push("dairy", "egg");
    limits = {
      max_total: priceIn(text) ?? agreedPrice(text, repliesBefore[i] ?? "", limits.max_total) ?? limits.max_total,
      max_eta_minutes: minutesIn(text) ?? limits.max_eta_minutes,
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
  return Object.fromEntries(Object.entries(merged).filter(([key, value]) =>
    value !== undefined && !(value === NO_LIMIT && tool === "search_restaurants" && key.startsWith("max_"))));
}
