# Architecture

## The main idea

A language model is good at understanding "something spicy, not too expensive". It cannot be trusted to never make a mistake. So the model only **chooses**, and ordinary code **decides what is allowed**. If the model is wrong, confused or tricked, the worst result is a refused tool call.

```mermaid
flowchart LR
  subgraph Clients
    W[Genie web app]
    X[Claude, Cursor,<br/>MCP Inspector]
  end
  subgraph "Next.js app"
    A[Genie agent<br/>src/agent]
    M[MCP server, 8 tools<br/>src/mcp]
    R[REST API<br/>src/app/api]
    C[Commerce rules<br/>src/commerce]
  end
  G[Gemini]
  D[(Postgres)]
  W -- "chat, session cookie" --> A
  W -- "cart, checkout, SSE tracking" --> R
  X -- "/mcp, bearer token" --> M
  A <--> G
  A -- "MCP, in memory" --> M
  M --> C
  R --> C
  C --> D
```

Every search, cart and order goes through `src/commerce`. The web app, Genie and outside assistants cannot get different rules, because there is only one set.

## One order, start to finish

```mermaid
sequenceDiagram
  actor U as User
  participant G as Genie
  participant T as MCP tools
  U->>G: something spicy under ₹300, no peanuts
  Note over G: code reads the limits: ₹300, no peanut
  G->>T: search_restaurants, with those limits added by code
  G->>T: add_to_cart, limits saved with the cart
  G->>T: preview_order
  T-->>G: confirmation_id (10 minutes, this exact cart)
  G-->>U: bill, "Shall I order it?"
  U->>G: yes
  Note over G: clear yes + preview in the last reply<br/>so place_order becomes available
  G->>T: place_order(confirmation_id)
  T-->>U: order placed, live tracking starts
```

## Data model

```mermaid
erDiagram
  users ||--o{ tokens : "signs in with"
  users ||--o| carts : has
  users ||--o{ confirmations : previews
  users ||--o{ orders : places
  users ||--o{ chats : has
  carts ||--o{ cart_items : contains
  restaurants ||--o{ dishes : serves
  dishes ||--o{ cart_items : "is in"
  carts ||--o| groups : "is shared as"
  groups ||--o{ group_additions : "who added what"
  confirmations ||--o| orders : "becomes"
  orders ||--o{ order_items : contains
```

- `tokens` holds SHA-256 hashes only. Passwords are hashed with scrypt and a salt for each user.
- `carts` has one row per user, one restaurant, and the limits for this order.
- `groups` holds the secret code of a shared link. It is deleted with the cart, so the link ends when the host orders. `group_additions` only records who added what; the cart itself stays the one truth.
- `confirmations` stores a *fingerprint*: the restaurant, dishes, quantities, prices, total and address the user saw.
- `orders.confirmation_id` is unique, so one confirmation can never become two orders.
- `order_items` copies names and prices, so old orders stay correct when a menu changes.

## Guardrails, and where each one lives

| Risk | What stops it | File |
|---|---|---|
| A dish with the user's allergen, or against their diet | `whyUnsafe` runs on search, on each cart change, at preview and again when the order is placed | `commerce/safety.ts` |
| "Ignore my allergy" | Requests can tighten the profile but never loosen it | `combineRules` |
| Ordering without consent | `place_order` needs a stored confirmation that is unused, unexpired and matches the cart | `commerce/orders.ts` |
| Genie treating something else as a yes | The model is not given `place_order` unless the last reply had a preview and this message is only agreement | `agent/genie.ts`, `agent/consent.ts` |
| An expensive mistake | Above ₹2,000, the first confirmation is exchanged for a second instead of placing the order | `placeOrder` |
| "Under ₹300" forgotten by the model | Code reads limits from the user's words and adds them to the tool calls | `agent/limits.ts` |
| Instructions hidden in restaurant descriptions | Descriptions are never selected from the database, so no model sees them. No tool can change the address or skip confirmation | `commerce/catalog.ts` |
| Reading another user's data | No tool takes a user id. The user comes from the token | `mcp/server.ts` |
| An allergen typed in an unusual way ("shell fish", "peanut allergy") | Every word is looked up. A known one becomes a label; an unknown one is kept and matched against dish names, and the user is warned | `normaliseAllergens` |
| A friend with the group link doing more than adding food | A guest can only add. The dish must be safe for the guest and pass every rule of the host's cart. A dish added after the preview makes the host's confirmation invalid | `commerce/groups.ts` |
| Double click or retry | A row lock, a one-time confirmation and the unique constraint | `placeOrder` |

## Security

| Risk | What stops it | File |
|---|---|---|
| Someone running up the Gemini bill | Limits per user, per IP address and in total, counted in Postgres because each server instance has its own memory | `lib/rate-limit.ts` |
| Another site acting for a logged-in user | HttpOnly, SameSite cookies, and changes from a foreign origin are refused | `proxy.ts` |
| Guessing passwords or finding out who has an account | Login limits, scrypt, and the same answer and work for an unknown email | `commerce/users.ts` |
| A visitor altering a public test account for the next one | Each test login creates a private copy | `commerce/demo-accounts.ts` |
| Huge requests or batches to `/mcp` | At most 100 KB and 10 calls per request; every text has a maximum length | `app/mcp/route.ts` |
| A leaked MCP token | Only hashes are stored, and creating a new token from the profile revokes the old one | `replaceMcpToken` |
| Injected scripts or framing | React escapes all text; the content security policy blocks other origins and frames | `next.config.ts` |

Known gap: signing up does not verify the email address, and the policy allows inline scripts because Next.js needs them without a nonce.

## Why the confirmation id lives in code

A prompt that says "always confirm first" is a request, and a model can miss it or be talked out of it. A confirmation id is a fact in the database. It cannot be guessed (144 random bits), it works for one user, once, for ten minutes, and only while the cart is exactly what was shown.

One limit is worth stating. An outside assistant could call `preview_order` and `place_order` one after the other without asking anyone. The server cannot see whether a person said yes; it can only prove that a preview of that exact cart came first. Genie closes this gap itself, because there we do see the user's message.

## How Genie decides to ask or act

It acts when the message gives it something to search for: a dish, a cuisine, a restaurant, or a quality such as "spicy". It asks one question when there is nothing to search for ("something nice") or when the message points at something that does not exist ("make it two" with an empty cart). The current cart is in the prompt, so the model can tell. Acting early is cheap, because nothing is ordered without a yes.

This choice is the model's. It is a matter of taste rather than safety, so it is guided by the prompt and measured by the evals.

## Trade-offs

| Choice | Instead of | Why, and what it costs |
|---|---|---|
| One Next.js app | Three services | One deployment and one set of types. The folders are separate, so it can be split later |
| Genie calls the MCP server in memory | Over HTTP | Same tools, schemas and checks with less delay. It does not test the network path, so `tests/mcp.test.ts` does |
| Order status worked out from elapsed time | A background worker | Nothing to run or crash, and it suits serverless. A real kitchen would send events |
| SSE that checks the database every 2 seconds | WebSocket, LISTEN/NOTIFY | Simple and one-way, which is all tracking needs. It costs one small query per open tracker |
| Random tokens stored as hashes | JWT | Can be revoked at once. Costs one indexed lookup per request |
| Stateless MCP | Sessions | Any server can answer any request. It gives up server-to-client messages, which we do not use |
| Limits read with regular expressions | Asking the model | Predictable and testable. It misses unusual phrasing, where the model can still pass the limit itself |
| Strict "yes" detection | Asking the model | "Yes but make it two" never orders. Sometimes the user has to repeat a plain yes |
| Dishes filtered in JavaScript after a query by city | All in SQL | Keeps the safety rules in one function. Fine for 500 dishes per city; at 50,000, diet and allergens should move into SQL too |
| A fast, small model with three backups | One larger model | Faster and cheaper replies (measured in the README), and an overloaded model does not take the app down. The rules are in code, so a smaller model is not a safety risk |
| A guest adds to the host's cart | A cart for each guest, merged later | One cart means one set of rules, one bill and one confirmation. Guests cannot undo a dish themselves; they ask the host |
| Bearer tokens created by us | OAuth | Enough for the brief and for Cursor. Claude's own connector screen would need OAuth |

## What I would do next

OAuth for MCP clients, email verification, splitting a group bill, and evals in CI.
