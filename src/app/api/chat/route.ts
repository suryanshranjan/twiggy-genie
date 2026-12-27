import { createUIMessageStreamResponse } from "ai";
import { z } from "zod";
import { latestChat, startChat } from "@/agent/chats";
import { replyTo } from "@/agent/genie";
import { requireUser, route } from "@/lib/http";

export const maxDuration = 120;
const body = z.object({ chatId: z.uuid(), text: z.string().trim().min(1).max(1000) });

export const GET = () => route(async () => latestChat((await requireUser()).id));
export const PUT = () => route(async () => startChat((await requireUser()).id)); // "New chat"

// The browser sends only the new text. History and any pending confirmation come from the database,
// so a tampered client cannot invent an earlier message or a "yes".
export const POST = (request: Request) => route(async () => {
  const user = await requireUser();
  const { chatId, text } = body.parse(await request.json());
  const { stream } = await replyTo(user, chatId, text);
  return createUIMessageStreamResponse({ stream });
});
