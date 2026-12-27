import { convertToModelMessages, isStepCount, streamText, toUIMessageStream, type LanguageModel, type UIMessage } from "ai";
import { viewCart } from "@/commerce/cart";
import { cuisinesIn } from "@/commerce/catalog";
import { listOrders } from "@/commerce/orders";
import type { User } from "@/commerce/users";
import { openChat, saveChat } from "./chats";
import { asksToIgnoreAllergy, isClearYes } from "./consent";
import { replyLanguage } from "./language";
import { readLimits, readSwappedOut } from "./limits";
import { explainFailure, genieModel } from "./model";
import { buildPrompt } from "./prompt";
import { connectTools, pendingConfirmation } from "./tools";

const MAX_STEPS = 10;
const MAX_SEARCHES = 4; // per reply; after that Genie must answer with what it has
const HISTORY = 30; // messages sent to the model; older ones stay in the database

interface Options { model?: LanguageModel; weather?: string | null }

/**
 * One turn of the conversation: takes the user's text and streams Genie's reply.
 *
 * Whether an order can be placed is decided here, before the model runs. place_order is offered only when
 * the previous reply ended with a preview and this message is a clear yes. Otherwise the model has no such tool.
 */
export async function replyTo(user: User, chatId: string, text: string, { model = genieModel(), weather = null }: Options = {}) {
  const chat = await openChat(user.id, chatId);
  const messages: UIMessage[] = [...chat.messages, { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] }];
  await saveChat(chatId, messages, null); // keeps the user's message even if the model fails

  const confirmedId = isClearYes(text) ? chat.pending : null;
  const [cart, pastOrders, cuisines, connection] = await Promise.all([
    viewCart(user), listOrders(user, 5), cuisinesIn(user.city),
    connectTools(user, readLimits(...currentOrder(messages)), readSwappedOut(text), confirmedId),
  ]);
  const { tools, calls, close } = connection;
  const language = replyLanguage(messages.filter((m) => m.role === "user").map(textOf));
  const withoutPlacing = Object.keys(tools).filter((name) => name !== "place_order");
  const nextTools = () => calls.filter((c) => c.tool === "search_restaurants").length < MAX_SEARCHES
    ? withoutPlacing : withoutPlacing.filter((name) => name !== "search_restaurants");

  const result = streamText({
    model,
    instructions: buildPrompt({ user, cart, pastOrders, cuisines, language, weather, now: new Date(), mayPlace: confirmedId !== null }),
    messages: await convertToModelMessages(recent(messages), { ignoreIncompleteToolCalls: true }),
    tools,
    activeTools: withoutPlacing,
    prepareStep: ({ stepNumber }) =>
      confirmedId && stepNumber === 0
        ? { activeTools: ["place_order"], toolChoice: { type: "tool", toolName: "place_order" } }
        : asksToIgnoreAllergy(text) && stepNumber === 0
          ? { activeTools: ["search_restaurants"], toolChoice: { type: "tool", toolName: "search_restaurants" } }
        : { activeTools: nextTools(), toolChoice: "auto" },
    stopWhen: isStepCount(MAX_STEPS),
    temperature: 0.2,
    maxRetries: 2,
  });

  const stream = toUIMessageStream({
    stream: result.stream,
    originalMessages: messages,
    generateMessageId: () => crypto.randomUUID(),
    onError: (error) => {
      console.error("Genie failed:", error instanceof Error ? error.message : error);
      return explainFailure(error);
    },
    onEnd: async ({ messages: updated }) => {
      await saveChat(chatId, updated, pendingConfirmation(calls));
      await close();
    },
  });
  return { stream, calls, result };
}

const textOf = (message: UIMessage) => message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ");

/** What the user said since their last completed order, and what Genie said before each message. "Under 300" should not carry over to the next meal. */
function currentOrder(messages: UIMessage[]): [said: string[], repliesBefore: string[]] {
  const lastOrder = messages.findLastIndex((m) =>
    m.parts.some((p) => p.type === "dynamic-tool" && p.toolName === "place_order" && p.state === "output-available" &&
      (p.output as { status?: string }).status === "PLACED"));
  const rest = messages.slice(lastOrder + 1);
  const said = rest.flatMap((m, i) => (m.role === "user" ? [{ text: textOf(m), before: rest[i - 1]?.role === "assistant" ? textOf(rest[i - 1]) : "" }] : []));
  return [said.map((s) => s.text), said.map((s) => s.before)];
}

/** The last messages, starting from one of the user's, which is what model APIs expect. */
function recent(messages: UIMessage[]): UIMessage[] {
  const tail = messages.slice(-HISTORY);
  return tail.slice(tail.findIndex((m) => m.role === "user"));
}
