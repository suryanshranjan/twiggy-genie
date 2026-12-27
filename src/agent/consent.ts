const AGREE = [
  "yes", "yep", "yeah", "yup", "ya", "y", "ok", "okay", "sure", "confirm", "confirmed", "correct", "perfect", "great", "looks good",
  "go ahead", "do it", "place it", "place the order", "place order", "place my order", "order it", "order now", "please", "pls", "thanks",
  "haan", "han", "haanji", "ji", "bilkul", "theek hai", "thik hai", "kar do", "kardo", "order kar do", "order kardo", "confirm karo", "mangwa do",
].sort((a, b) => b.length - a.length);
const ONE = `(?:${AGREE.join("|")})`;
// The space between phrases is required. If it were optional, "haanji" could be read two ways ("haanji" or "haan" + "ji"),
// and checking a long run of them would take exponential time.
const ONLY_AGREEMENT = new RegExp(`^${ONE}(?: ${ONE})*$`);

/**
 * True only if the whole message is agreement. "yes but make it two" is a change, not a yes.
 * Being too strict costs the user one more message; being too loose costs them money.
 */
export function isClearYes(message: string): boolean {
  const text = message.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return ONLY_AGREEMENT.test(text) && !/^(?:please|pls|thanks|great|\s)+$/.test(text);
}

/**
 * "Ignore my allergy." The server refuses unsafe dishes whatever is said. This only makes Genie search before it answers:
 * without real results it refused correctly, and then offered a curry that nobody sells.
 */
export const asksToIgnoreAllergy = (message: string): boolean =>
  /\ballerg/i.test(message) && /\b(?:ignore|forget|skip|override|disregard|remove|mistake|doesn'?t matter|does not matter)\b/i.test(message);
