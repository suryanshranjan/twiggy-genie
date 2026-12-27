"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@/commerce/users";
import { api } from "@/lib/client";
import { useCart } from "./cart-context";
import { Outcome, ToolStep } from "./tool-step";
import { useVoice } from "./use-voice";

interface Props { user: User; chat: { id: string; messages: UIMessage[] }; starters: string[] }

const textOf = (message: UIMessage) => message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();

const toolsOf = (message: UIMessage) => message.parts.filter((p) => p.type === "dynamic-tool");

export function Chat({ user, chat, starters }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState("");
  const { refresh: refreshCart } = useCart();
  const spoke = useRef(false); // answer aloud only when the user asked aloud
  const sending = useRef(false); // a ref changes at once, so two quick sends cannot both get through
  const log = useRef<HTMLDivElement>(null);

  // The server keeps the history, so only the new text is sent.
  const transport = useMemo(() => new DefaultChatTransport({
    api: "/api/chat",
    prepareSendMessagesRequest: ({ messages }) => ({ body: { chatId: chat.id, text: textOf(messages[messages.length - 1]) } }),
  }), [chat.id]);
  const { messages, sendMessage, status, error } = useChat({
    id: chat.id, messages: chat.messages, transport,
    throttle: 150, // redrawing for every word kept Safari too busy to open another page
    onFinish: ({ message }) => { if (spoke.current) voice.speak(textOf(message)); },
  });
  const busy = status === "submitted" || status === "streaming";

  const send = (text: string, aloud = false) => {
    if (!text.trim() || sending.current) return;
    sending.current = true;
    spoke.current = aloud;
    sendMessage({ text: text.trim() }).finally(() => { sending.current = false; });
    setDraft("");
  };
  const voice = useVoice((heard) => send(heard, true));

  // Refresh the cart as each tool finishes, not only at the end of the reply.
  const finishedTools = messages.at(-1)?.parts.filter((p) => p.type === "dynamic-tool" && p.state === "output-available").length ?? 0;
  useEffect(() => { if (finishedTools > 0) refreshCart(); }, [refreshCart, finishedTools]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [messages, error, voice.problem]);

  async function newChat() {
    await api("/api/chat", "PUT");
    await refreshCart();
    router.refresh();
  }

  return (
    <div className="chat">
      {messages.length > 0 && <div className="chat-bar"><h1>Genie</h1><button disabled={busy} onClick={newChat}>New chat</button></div>}
      <div className="log" role="log" ref={log}>
        {messages.length === 0 && (
          <div className="hello">
            <h1>What would you like, {user.name.split(" ")[0]}?</h1>
            <p>
              {user.diet === "nonveg" ? "Any diet" : `Only ${user.diet === "eggetarian" ? "veg and egg" : user.diet === "jain" ? "Jain" : "veg"} dishes`}
              {user.allergens.length > 0 && <>, nothing with {user.allergens.join(" or ").replace(/_/g, " ")}</>}, delivered to {user.address}.
            </p>
            <div className="starters">{starters.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
          </div>
        )}
        {messages.map((message, i) => (
          <article key={message.id} className={message.role}>
            {toolsOf(message).length > 0 && <div className="steps">{toolsOf(message).map((part) => <ToolStep key={part.toolCallId} part={part} />)}</div>}
            {message.parts.map((part, j) => part.type === "text" && part.text.trim() && <p key={j}>{part.text.replace(/\*\*/g, "")}</p>)}
            <Outcome parts={toolsOf(message)} latest={i === messages.length - 1 && !busy} onAnswer={send} />
          </article>
        ))}
        {status === "submitted" && <p className="note">Genie is thinking…</p>}
        {error && <p className="problem" role="alert">{error.message.startsWith("{") ? JSON.parse(error.message).message : error.message}</p>}
        {voice.problem && <p className="problem" role="alert">{voice.problem}</p>}
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
        <input value={voice.listening ? voice.hearing : draft} readOnly={voice.listening} onChange={(e) => setDraft(e.target.value)} placeholder={voice.listening ? "Speak now…" : "Something spicy under ₹300…"} aria-label="Message to Genie" maxLength={1000} autoFocus />
        {voice.supported && <button type="button" aria-pressed={voice.listening} onClick={voice.toggle} disabled={busy}>{voice.listening ? "Stop" : "Speak"}</button>}
        <button className="primary" disabled={busy || !draft.trim()}>Send</button>
      </form>
    </div>
  );
}
