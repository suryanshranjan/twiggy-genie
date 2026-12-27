import { latestChat } from "@/agent/chats";
import { Chat } from "@/components/chat";
import { currentUser } from "@/lib/http";
import { startersFor } from "@/lib/starters";
import { weatherAt } from "@/lib/weather";

export default async function ChatPage() {
  const user = await currentUser();
  if (!user) return null;
  const [{ id, messages }, weather] = await Promise.all([latestChat(user.id), weatherAt(user)]);
  return <Chat key={id} user={user} chat={{ id, messages }} starters={startersFor(new Date(), user.diet, weather)} />;
}
