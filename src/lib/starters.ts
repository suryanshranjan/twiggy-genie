import type { Diet } from "@/commerce/safety";

/** Suggestions that suit the time of day in India, the weather and the user's diet. */
export function startersFor(now: Date, diet: Diet, weather: string | null): string[] {
  const [first, second, third] = byTime(now, diet);
  if (weather?.startsWith("raining")) return [first, second, "Something hot and spicy for the rain"];
  if (weather?.startsWith("hot")) return [first, second, "Something light for this heat"];
  return [first, second, third];
}

function byTime(now: Date, diet: Diet): string[] {
  const hour = Number(now.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }));
  const eatsMeat = diet === "nonveg";
  if (hour >= 5 && hour < 11) return ["Idli for breakfast, quickly", "A masala dosa under ₹250", "Kuch halka nashta chahiye"];
  if (hour >= 11 && hour < 16) {
    return [eatsMeat ? "Chicken biryani for two" : "A light lunch under ₹300", "Something spicy in 40 minutes", "Something healthy for lunch"];
  }
  if (hour >= 16 && hour < 19) return ["A chaat under ₹200", "Kuch meetha, 200 ke andar", "A quick evening snack"];
  return [eatsMeat ? "Butter chicken and jeera rice" : "Jeera rice and something with gravy", "Dinner under ₹350", "Kuch teekha khana hai"];
}
