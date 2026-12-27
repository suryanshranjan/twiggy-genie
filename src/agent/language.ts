const HINGLISH = /\b(?:hai|hain|nahi|nahin|kya|kuch|chahiye|mujhe|mera|mere|aap|bhai|yaar|haan|karo|kardo|kar do|dena|dedo|mangwa\w*|teekha|meetha|khana|ke andar|ki jagah|accha|theek)\b/i;

/** The language to answer in, judged from the user's last two messages so that a bare "ok" does not switch it. */
export function replyLanguage(userMessages: string[]): string {
  const recent = userMessages.slice(-2).join(" ");
  if (/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(recent)) return "the language and script the user is writing in";
  return HINGLISH.test(recent) ? "Hinglish (Hindi in Latin letters)" : "English";
}
