"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@/commerce/users";
import { api } from "@/lib/client";
import { Bill, type CartView } from "./bill";
import { Settings } from "./settings";
import { ToolStep } from "./tool-step";
import { useVoice } from "./use-voice";

interface Props { user: User; chat: { id: string; messages: UIMessage[] }; starters: string[] }

const textOf = (message: UIMessage) => message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();

export function Genie({ user, chat, starters }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState("");
  const [cart, setCart] = useState<CartView>();
  const [cartProblem, setCartProblem] = useState("");
  const [cartBusy, setCartBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const spoke = useRef(false); // answer aloud only when the user asked aloud
  const end = useRef<HTMLDivElement>(null);

  // The server keeps the history, so only the new text is sent.
  const transport = useMemo(() => new DefaultChatTransport({
    api: "/api/chat",
    prepareSendMessagesRequest: ({ messages }) => ({ body: { chatId: chat.id, text: textOf(messages[messages.length - 1]) } }),
  }), [chat.id]);
  const { messages, sendMessage, status, error } = useChat({
    id: chat.id, messages: chat.messages, transport,
    onFinish: ({ message }) => { if (spoke.current) voice.speak(textOf(message)); },
  });
  const busy = status === "submitted" || status === "streaming";

  const send = (text: string, aloud = false) => {
    if (!text.trim() || busy) return;
    spoke.current = aloud;
    sendMessage({ text: text.trim() });
    setDraft("");
  };
  const voice = useVoice((heard) => send(heard, true));

  const loadCart = useCallback(() => api<CartView>("/api/cart").then(setCart).catch(() => {}), []);
  // Refresh the cart as each tool finishes, not only at the end of the reply.
  const finishedTools = messages.at(-1)?.parts.filter((p) => p.type === "dynamic-tool" && p.state === "output-available").length ?? 0;
  useEffect(() => { loadCart(); }, [loadCart, finishedTools, status]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages]);

  async function changeQuantity(dish_id: string, quantity: number) {
    setCartBusy(true);
    setCartProblem("");
    try { setCart(await api<CartView>("/api/cart", "POST", { dish_id, quantity, mode: "set" })); }
    catch (problem) { setCartProblem((problem as Error).message); }
    setCartBusy(false);
  }

  return (
    <div className="app">
      <header className="top">
        <p className="brand">Twiggy <span>Genie</span></p>
        <button onClick={async () => { await api("/api/chat", "PUT"); router.refresh(); }} disabled={busy}>New chat</button>
        <button onClick={() => setSettingsOpen(true)}>{user.name}</button>
      </header>

      <main className="chat">
        <div className="log" role="log">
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
              {message.parts.map((part, j) => {
                if (part.type === "text") return part.text.trim() && <p key={j}>{part.text.replace(/\*\*/g, "")}</p>;
                if (part.type === "dynamic-tool") return <ToolStep key={part.toolCallId} part={part} latest={i === messages.length - 1 && !busy} onAnswer={send} />;
                return null;
              })}
            </article>
          ))}
          {status === "submitted" && <p className="note">Genie is thinking…</p>}
          {error && <p className="problem" role="alert">{error.message.startsWith("{") ? JSON.parse(error.message).message : error.message}</p>}
          <div ref={end} />
        </div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Something spicy under ₹300…" aria-label="Message to Genie" maxLength={1000} autoFocus />
          {voice.supported && <button type="button" aria-pressed={voice.listening} onClick={voice.toggle} disabled={busy}>{voice.listening ? "Listening…" : "Speak"}</button>}
          <button className="primary" disabled={busy || !draft.trim()}>Send</button>
        </form>
      </main>

      <aside className="cart">
        <details ref={(el) => { if (el && matchMedia("(min-width: 54.01rem)").matches) el.open = true; }}>
          <summary>Your cart{cart && cart.items.length > 0 && <span>₹{cart.total}</span>}</summary>
          {cart && <Bill cart={cart} onQuantity={changeQuantity} busy={cartBusy || busy} />}
          {cartProblem && <p className="problem" role="alert">{cartProblem}</p>}
          {cart && cart.items.length > 0 && <button className="primary" disabled={busy} onClick={() => send("Show me the final bill")}>Review and order</button>}
        </details>
      </aside>
      {settingsOpen && <Settings user={user} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
