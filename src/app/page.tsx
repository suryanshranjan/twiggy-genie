import { Genie } from "@/components/genie";
import { Welcome } from "@/components/welcome";
import { latestChat } from "@/agent/chats";
import { currentUser } from "@/lib/http";
import { startersFor } from "@/lib/starters";

export default async function Home() {
  const user = await currentUser();
  if (!user) return <Welcome />;
  const chat = await latestChat(user.id);
  return <Genie key={chat.id} user={user} chat={{ id: chat.id, messages: chat.messages }} starters={startersFor(new Date(), user.diet)} />;
}
