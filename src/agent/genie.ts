import { google } from "@ai-sdk/google";
import { convertToModelMessages, isStepCount, streamText, toUIMessageStream, type LanguageModel, type UIMessage } from "ai";
import { viewCart } from "@/commerce/cart";
import { listOrders } from "@/commerce/orders";
import type { User } from "@/commerce/users";
import { openChat, saveChat } from "./chats";
import { isClearYes } from "./consent";
import { readLimits } from "./limits";
import { buildPrompt } from "./prompt";
import { connectTools, pendingConfirmation } from "./tools";

export const MODEL_ID = process.env.GENIE_MODEL ?? "gemini-3.8-flash";
const MAX_STEPS = 10;
const HISTORY = 30; // messages sent to the model; older ones stay in the database

/**
 * One turn of the conversation: takes the user's text and streams Genie's reply.
 *
 * Whether an order can be placed is decided here, before the model runs. place_order is offered only when
 * the previous reply ended with a preview and this message is a clear yes. Otherwise the model has no such tool.
 */
export async function replyTo(user: User, chatId: string, text: string, model: LanguageModel = google(MODEL_ID)) {
  const chat = await openChat(user.id, chatId);
  const messages: UIMessage[] = [...chat.messages, { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] }];
  await saveChat(chatId, messages, null); // keeps the user's message even if the model fails

  const confirmedId = isClearYes(text) ? chat.pending : null;
  const [cart, pastOrders, connection] = await Promise.all([
    viewCart(user), listOrders(user, 5), connectTools(user, readLimits(currentOrderTexts(messages)), confirmedId),
  ]);
  const { tools, calls, close } = connection;
  const withoutPlacing = Object.keys(tools).filter((name) => name !== "place_order");

  const result = streamText({
    model,
    instructions: buildPrompt({ user, cart, pastOrders, now: new Date(), mayPlace: confirmedId !== null }),
    messages: await convertToModelMessages(recent(messages), { ignoreIncompleteToolCalls: true }),
    tools,
    activeTools: withoutPlacing,
    prepareStep: ({ stepNumber }) =>
      confirmedId && stepNumber === 0
        ? { activeTools: ["place_order"], toolChoice: { type: "tool", toolName: "place_order" } }
        : { activeTools: withoutPlacing, toolChoice: "auto" },
    stopWhen: isStepCount(MAX_STEPS),
    temperature: 0.2,
    maxRetries: 3,
  });

  const stream = toUIMessageStream({
    stream: result.stream,
    originalMessages: messages,
    generateMessageId: () => crypto.randomUUID(),
    onError: (error) => {
      console.error(error);
      return "Genie could not finish that reply. Your cart is saved, so please try again.";
    },
    onEnd: async ({ messages: updated }) => {
      await saveChat(chatId, updated, pendingConfirmation(calls));
      await close();
    },
  });
  return { stream, calls, result };
}

const textOf = (message: UIMessage) => message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ");

/** What the user said since their last completed order. "Under 300" should not carry over to the next meal. */
function currentOrderTexts(messages: UIMessage[]): string[] {
  const lastOrder = messages.findLastIndex((m) =>
    m.parts.some((p) => p.type === "dynamic-tool" && p.toolName === "place_order" && p.state === "output-available" &&
      (p.output as { status?: string }).status === "PLACED"));
  return messages.slice(lastOrder + 1).filter((m) => m.role === "user").map(textOf);
}

/** The last messages, starting from one of the user's, which is what model APIs expect. */
function recent(messages: UIMessage[]): UIMessage[] {
  const tail = messages.slice(-HISTORY);
  return tail.slice(tail.findIndex((m) => m.role === "user"));
}
