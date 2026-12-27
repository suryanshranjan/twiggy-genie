import type { UIMessage } from "ai";
import { CommerceError } from "@/commerce/errors";
import { getDb } from "@/db/client";

export interface Chat { id: string; messages: UIMessage[]; pending: string | null }

export async function startChat(userId: string): Promise<Chat> {
  const [chat] = await (await getDb()).query<Chat>("INSERT INTO chats (user_id) VALUES ($1) RETURNING id, messages, pending", [userId]);
  return chat;
}

export async function latestChat(userId: string): Promise<Chat> {
  const [chat] = await (await getDb()).query<Chat>(
    "SELECT id, messages, pending FROM chats WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1", [userId]);
  return chat ?? startChat(userId);
}

/** Loads a chat and takes its pending confirmation, so one "yes" can be used only once. */
export async function openChat(userId: string, chatId: string): Promise<Chat> {
  return (await getDb()).transaction(async (tx) => {
    const [chat] = await tx.query<Chat>("SELECT id, messages, pending FROM chats WHERE id = $1 AND user_id = $2 FOR UPDATE", [chatId, userId]);
    if (!chat) throw new CommerceError("NOT_FOUND", "This chat does not exist.");
    await tx.query("UPDATE chats SET pending = NULL WHERE id = $1", [chatId]);
    return chat;
  });
}

export async function saveChat(chatId: string, messages: UIMessage[], pending: string | null) {
  await (await getDb()).query("UPDATE chats SET messages = $2::json, pending = $3, updated_at = now() WHERE id = $1",
    [chatId, JSON.stringify(messages), pending]);
}
