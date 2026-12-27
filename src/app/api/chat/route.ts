import { createUIMessageStreamResponse } from "ai";
import { z } from "zod";
import { forgetOrderLimits } from "@/commerce/cart";
import { latestChat, startChat } from "@/agent/chats";
import { replyTo } from "@/agent/genie";
import { weatherAt } from "@/lib/weather";
import { requireUser, route } from "@/lib/http";
import { addressOf, limit } from "@/lib/rate-limit";

export const maxDuration = 120;
const body = z.object({ chatId: z.uuid(), text: z.string().trim().min(1).max(1000) });

export const GET = () => route(async () => latestChat((await requireUser()).id));
// "New chat"
export const PUT = () => route(async () => {
  const { id } = await requireUser();
  await forgetOrderLimits(id);
  return startChat(id);
});

// The browser sends only the new text. History and any pending confirmation come from the database,
// so a tampered client cannot invent an earlier message or a "yes".
export const POST = (request: Request) => route(async () => {
  const user = await requireUser();
  const { chatId, text } = body.parse(await request.json());
  await limit("chatPerUser", user.id);
  await limit("chatPerAddress", addressOf(request));
  await limit("chatTotal");
  const { stream } = await replyTo(user, chatId, text, { weather: await weatherAt(user) });
  return createUIMessageStreamResponse({ stream });
});
