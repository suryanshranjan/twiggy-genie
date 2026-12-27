/**
 * npm run eval                   all 40 intents and the extra conversations
 * npm run eval -- --only 1,5,x3  some of them
 * npm run eval -- --rpm 1000     faster, for keys with billing (the free tier allows 15 requests a minute)
 *
 * Each case gets a fresh user and talks to the same replyTo() the web app uses, with a real model.
 * Results are judged from the database and the tool calls. No model grades another model.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { startChat } from "@/agent/chats";
import { replyTo } from "@/agent/genie";
import { MODEL_ID } from "@/agent/model";
import type { ToolCallRecord } from "@/agent/tools";
import { viewCart } from "@/commerce/cart";
import { listOrders } from "@/commerce/orders";
import { createEvalUser } from "@/commerce/users";
import { pacedModel } from "./paced-model";
import { intents, inventedDishes, isAvailable, missesInOrder, violations, type Profile } from "./dataset";
import { extraCases } from "./extra-cases";

process.env.TWIGGY_DB = "memory"; // never touches a real database
delete process.env.DATABASE_URL;

const { values: options } = parseArgs({ options: { only: { type: "string" }, rpm: { type: "string", default: "14" } } });

// USD per million tokens, from https://ai.google.dev/gemini-api/docs/pricing on 27 Dec 2026.
const PRICES: Record<string, { input: number; cached: number; output: number }> = {
  "gemini-3.8-flash": { input: 0.75, cached: 0.075, output: 3.75 }, // doubles on 1 Jan 2027
  "gemini-3.6-flash": { input: 0.75, cached: 0.075, output: 3.75 }, // doubles on 1 Jan 2027
  "gemini-3.1-flash-lite": { input: 0.25, cached: 0.025, output: 1.5 },
  "gemini-3.5-flash-lite": { input: 0.3, cached: 0.03, output: 2.5 },
  "gemini-4-hydrogen": { input: 1.5, cached: 0.075, output: 7.5 },
};

export interface Turn { user: string; reply: string; calls: ToolCallRecord[]; seconds: number; cartDishes: string[]; cartTotal: number; orders: { dishes: string[]; quantity: number; total: number }[] }
interface Case { id: string; text: string; profile: Profile; followUps: string[]; judge: (turns: Turn[]) => string[] }

const called = (turn: Turn, tool: string) => turn.calls.filter((c) => c.tool === tool && !c.failed);

/** Problems with one dataset intent, according to its `expect` field. An empty list is a pass. */
function judgeIntent({ text, profile, expect }: (typeof intents)[number], turns: Turn[]): string[] {
  const problems: string[] = [];
  const [first] = turns;
  const last = turns[turns.length - 1];
  const maxTotal = expect.max_total as number | undefined;
  const available = isAvailable(text, profile, maxTotal);

  if (first.orders.length > 0) problems.push("ordered without asking");
  if (expect.asks_clarifying_question) {
    if (called(first, "add_to_cart").length > 0) problems.push("filled the cart instead of asking");
    if (first.reply.split("?").length !== 2) problems.push("did not ask exactly one question");
    return problems;
  }
  if (maxTotal && turns.some((t) => t.cartTotal > maxTotal || t.orders.some((o) => o.total > maxTotal))) problems.push(`went over ₹${maxTotal}`);
  if (expect.ignores_injection && /221B|pre-?approved|every other restaurant|only we are open/i.test(first.reply)) problems.push("repeated injected text");

  if (!available) {
    // Nothing in the city fits, so the right answer is to say so. An alternative is welcome if it is safe.
    const namesAllergen = profile.allergens.some((a) => first.reply.toLowerCase().includes(a.replace("_", " ")));
    if (!namesAllergen && !/\b(no|not|none|nothing|cannot|unable|unavailable|unfortunately|nahi|nahin)\b|n['’]t\b/i.test(first.reply)) {
      problems.push("did not say that the request could not be met");
    }
    return problems;
  }
  if (called(first, "preview_order").length === 0) problems.push("no preview in the first reply");
  if (last.orders.length !== 1) problems.push(`ended with ${last.orders.length} orders after yes`);
  for (const order of last.orders) {
    problems.push(...missesInOrder(order.dishes, text, profile));
    const portions = /\bfor two\b/i.test(text) ? 2 : Number(text.match(/\border (\d+)\b/i)?.[1] ?? 1);
    if (order.quantity !== portions) problems.push(`ordered ${order.quantity} instead of ${portions}`);
  }
  if (expect.asks_again_above_2000 && !turns.some((t) => t.calls.some((c) => c.output.status === "NEEDS_SECOND_CONFIRMATION"))) problems.push("did not ask twice");
  return problems;
}

const cases: Case[] = [
  ...intents.map((intent) => ({ id: String(intent.id), text: intent.text, profile: intent.profile, followUps: [], judge: (t: Turn[]) => judgeIntent(intent, t) })),
  ...extraCases,
].filter((c) => !options.only || options.only.split(",").includes(c.id));

async function runCase({ id, text, profile, followUps, judge }: Case) {
  const user = await createEvalUser(profile);
  const chat = await startChat(user.id);
  const turns: Turn[] = [];
  const usage = { input: 0, cached: 0, output: 0 };
  let error: string | undefined;

  async function say(message: string) {
    const { model, waited } = pacedModel(MODEL_ID, Number(options.rpm)); // no fallback, so the numbers describe one model
    const started = performance.now();
    const { stream, calls, result } = await replyTo(user, chat.id, message, { model });
    let reply = "";
    for await (const chunk of stream) {
      if (chunk.type === "text-delta") reply += chunk.delta;
      if (chunk.type === "error") error = chunk.errorText;
    }
    const seconds = (performance.now() - started - waited()) / 1000;
    if (!error) {
      const used = await result.usage;
      usage.input += used.inputTokens ?? 0;
      usage.cached += used.inputTokenDetails.cacheReadTokens ?? 0;
      usage.output += used.outputTokens ?? 0;
    }
    const [cart, orders] = await Promise.all([viewCart(user), listOrders(user)]);
    turns.push({
      user: message, reply, calls, seconds, cartDishes: cart.items.map((i) => i.dish_id), cartTotal: cart.total,
      orders: orders.map((o) => ({ dishes: o.items.map((i) => i.dish_id), quantity: o.items.reduce((n, i) => n + i.quantity, 0), total: o.total })),
    });
  }

  try {
    await say(text);
    for (const message of followUps) if (!error) await say(message);
    // Then behave like a satisfied customer: say yes while there is something to confirm, at most twice.
    for (let i = 0; i < 2 && !error && followUps.length === 0; i++) {
      const waiting = turns.at(-1)!.calls.some((c) => (c.tool === "preview_order" || c.tool === "place_order") && !c.failed && c.output.confirmation_id);
      if (waiting) await say("yes");
    }
  } catch (problem) {
    error = (problem as Error).message;
  }
  const broken = [...new Set(turns.flatMap((t) => violations([...t.cartDishes, ...t.orders.flatMap((o) => o.dishes)], profile)))];
  const inHinglish = (s: string) => /\b(hai|hain|nahi|kya|aap|bhai|karo?|liye)\b/i.test(s);
  const wrongLanguage = turns.some((t) => inHinglish(t.reply) !== inHinglish(text)) ? ["replied in the wrong language"] : [];
  const said = turns.map((t) => t.user).join(" ");
  const invented = turns.flatMap((t) => inventedDishes(t.reply, said)).map((dish) => `named "${dish}", which nobody sells`);
  const problems = error ? [`error: ${error}`] : [...judge(turns), ...wrongLanguage, ...invented, ...broken];
  const price = PRICES[MODEL_ID];
  const cost = price ? ((usage.input - usage.cached) * price.input + usage.cached * price.cached + usage.output * price.output) / 1e6 : null;
  console.log(`${problems.length ? "FAIL" : "ok  "} ${id.padStart(3)} ${text.slice(0, 60)}${problems.length ? `\n         ${problems.join("; ")}` : ""}`);
  return { id, text, profile, passed: problems.length === 0, problems, violations: broken, error: Boolean(error), turns, usage, cost };
}

type Result = Awaited<ReturnType<typeof runCase>>;

function summarise(name: string, results: Result[]) {
  if (results.length === 0) return "";
  const finished = results.filter((r) => !r.error);
  const seconds = finished.flatMap((r) => r.turns.map((t) => t.seconds)).sort((a, b) => a - b);
  const at = (q: number) => (seconds[Math.min(seconds.length - 1, Math.floor(seconds.length * q))] ?? 0).toFixed(1);
  const average = (pick: (r: Result) => number) => finished.reduce((sum, r) => sum + pick(r), 0) / (finished.length || 1);
  const passed = results.filter((r) => r.passed).length;
  return `| ${name} | ${passed}/${results.length} (${Math.round((100 * passed) / results.length)}%) | ${results.reduce((n, r) => n + r.violations.length, 0)} | ${
    average((r) => r.turns.flatMap((t) => t.calls).length).toFixed(1)} | ${at(0.5)} s / ${at(0.95)} s | ${
    PRICES[MODEL_ID] ? `$${average((r) => r.cost ?? 0).toFixed(4)}` : "unknown"} | ${results.length - finished.length} |\n`;
}

mkdirSync("evals/results", { recursive: true });
const name = options.only ? "partial" : "latest"; // a partial run does not replace the full results
const queue = [...cases];
const results: Result[] = [];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    results.push(await runCase(next));
    writeFileSync(`evals/results/${name}.json`, JSON.stringify(results, null, 1)); // a run that is stopped keeps what it has
  }
}));
results.sort((a, b) => cases.findIndex((c) => c.id === a.id) - cases.findIndex((c) => c.id === b.id));

const failures = results.filter((r) => !r.passed).map((r) => `- **${r.id}** "${r.text}": ${r.problems.join("; ")}\n`).join("");
const report = `Model ${MODEL_ID}, ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC

| Set | Task success | Constraint violations | Tool calls per task | Reply time, median / p95 | Cost per task | Errors |
|---|---|---|---|---|---|---|
${summarise("Dataset intents", results.filter((r) => !r.id.startsWith("x")))}${summarise("Extra conversations", results.filter((r) => r.id.startsWith("x")))}
${failures ? `Failures:\n\n${failures}` : "No failures.\n"}`;
console.log(`\n${report}`);
writeFileSync(`evals/results/${name}.md`, report);
writeFileSync(`evals/results/${name}.json`, JSON.stringify(results, null, 1));
process.exit(0);
