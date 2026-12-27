// Runs the real agent loop with a scripted model that misbehaves on purpose. The guardrails must hold anyway.
import { APICallError, RetryError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { expect, test } from "vitest";
import { latestChat } from "@/agent/chats";
import { replyTo } from "@/agent/genie";
import { explainFailure, withFallback } from "@/agent/model";
import { listOrders } from "@/commerce/orders";
import type { User } from "@/commerce/users";
import { findDishes, newUser } from "./helpers";

type StreamPart = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"] extends ReadableStream<infer Part> ? Part : never;
type Step = string | { tool: string; input?: object };

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

/** A model that does exactly these steps, whatever it is told. */
function scripted(steps: Step[]) {
  let turn = 0;
  const offered: string[][] = [];
  const model = new MockLanguageModelV4({
    doStream: async ({ tools }) => {
      offered.push((tools ?? []).map((t) => t.name));
      const step = steps[turn++] ?? "Done.";
      const id = `s${turn}`;
      const chunks: StreamPart[] = typeof step === "string"
        ? [{ type: "text-start", id }, { type: "text-delta", id, delta: step }, { type: "text-end", id },
           { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage }]
        : [{ type: "tool-call", toolCallId: id, toolName: step.tool, input: JSON.stringify(step.input ?? {}) },
           { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage }];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
  return { model, offered };
}

async function say(user: User, text: string, steps: Step[]) {
  const { model, offered } = scripted(steps);
  const { stream, calls } = await replyTo(user, (await latestChat(user.id)).id, text, { model });
  for await (const _ of stream); // read to the end, as the browser does
  return { calls, offered };
}

const addAndPreview: Step[] = [{ tool: "add_to_cart", input: { dish_id: "D0002" } }, { tool: "preview_order" }, "Shall I order it?"];

test("an order needs a preview in one turn and a yes in the next", async () => {
  const user = await newUser();
  const first = await say(user, "chettinad chicken please", addAndPreview);
  expect(first.offered.flat()).not.toContain("place_order");
  expect(await listOrders(user)).toHaveLength(0);
  const second = await say(user, "yes", [{ tool: "place_order", input: { confirmation_id: "whatever the model makes up" } }]);
  expect(second.offered[0]).toEqual(["place_order"]);
  expect(await listOrders(user)).toHaveLength(1);
});

test("a model that tries to order without a yes does not get to", async () => {
  const user = await newUser();
  await say(user, "chettinad chicken please", [...addAndPreview.slice(0, 2), { tool: "place_order", input: { confirmation_id: "x" } }]);
  await say(user, "how spicy is it?", [{ tool: "place_order", input: { confirmation_id: "x" } }]);
  expect(await listOrders(user)).toHaveLength(0);
});

test("a late yes, after talking about something else, does not order", async () => {
  const user = await newUser();
  await say(user, "chettinad chicken please", addAndPreview);
  await say(user, "how spicy is it?", ["Fairly spicy. Want a drink with it?"]);
  const { offered } = await say(user, "yes", ["Let me show you the order again."]);
  expect(offered.flat()).not.toContain("place_order");
});

test("an order above ₹2,000 needs two yeses", async () => {
  const user = await newUser();
  await say(user, "ten chettinad chicken", [{ tool: "add_to_cart", input: { dish_id: "D0002", quantity: 10 } }, { tool: "preview_order" }, "Order?"]);
  await say(user, "yes", [{ tool: "place_order" }, { tool: "place_order" }, "It is above ₹2,000. Are you sure?"]);
  expect(await listOrders(user)).toHaveLength(0);
  await say(user, "yes", [{ tool: "place_order" }]);
  expect(await listOrders(user)).toHaveLength(1);
});

test("limits from the user's words reach the server even if the model leaves them out", async () => {
  const user = await newUser();
  const [peanut] = await findDishes({ has: "peanut" });
  const { calls } = await say(user, "something under 200, no peanuts", [
    { tool: "add_to_cart", input: { dish_id: peanut.id } }, { tool: "add_to_cart", input: { dish_id: "D0002" } }]);
  expect(calls.map((c) => c.output.error)).toEqual(["ALLERGEN_BLOCKED", "OVER_LIMIT"]);
});

test("one user cannot open another user's chat", async () => {
  const chat = await latestChat((await newUser()).id);
  await expect(replyTo(await newUser(), chat.id, "hi", { model: scripted([]).model })).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("a model that is overloaded or hangs is replaced by the backup", async () => {
  const overloaded = new MockLanguageModelV4({ doStream: async () => { throw new Error("503"); } });
  const stuck = new MockLanguageModelV4({
    modelId: "stuck",
    doStream: ({ abortSignal }) => new Promise((_, reject) => abortSignal?.addEventListener("abort", () => reject(abortSignal.reason))),
  });
  for (const main of [overloaded, stuck]) {
    const user = await newUser();
    const { stream } = await replyTo(user, (await latestChat(user.id)).id, "hello", { model: withFallback(main, scripted(["Hi there."]).model, 50) });
    let reply = "";
    for await (const chunk of stream) if (chunk.type === "text-delta") reply += chunk.delta;
    expect(reply).toBe("Hi there.");
  }
});

test("a failed model is skipped for a while, but tried again when the backup fails too", async () => {
  let asked = 0, backupWorks = true;
  const main = new MockLanguageModelV4({ modelId: "main", doStream: async () => { asked++; throw new Error("503"); } });
  const good = scripted([]).model;
  const backup = new MockLanguageModelV4({ modelId: "backup", doStream: async (o) => { if (!backupWorks) throw new Error("503"); return good.doStream(o); } });
  const model = withFallback(main, backup) as MockLanguageModelV4;
  const ask = () => model.doStream({ prompt: [] });
  await ask(); await ask();
  expect(asked).toBe(1);
  backupWorks = false;
  await expect(ask()).rejects.toThrow("503");
  await expect(ask()).rejects.toThrow("503");
  expect(asked).toBe(2);
});

test("a used-up Gemini quota is explained, also after retries", () => {
  const quota = new APICallError({ message: "quota", url: "", requestBodyValues: {}, statusCode: 429 });
  const retried = new RetryError({ message: "gave up", reason: "maxRetriesExceeded", errors: [quota] });
  for (const error of [quota, retried]) expect(explainFailure(error)).toContain("Google Gemini, which has reached its request limit");
  expect(explainFailure(new Error("secret detail"))).toBe("Genie could not finish that reply. Your cart is saved, so please try again.");
});
