# Twiggy Genie

Order food by saying what you feel like eating, from Twiggy's own chat or from any assistant that speaks MCP.

> "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."

One Next.js app holds three pieces:

| Piece | Where | What it does |
|---|---|---|
| Commerce | `src/commerce` | Restaurants, menus, carts, orders and every safety rule |
| MCP server | `src/mcp`, served at `/mcp` | Eight typed tools over Streamable HTTP, with a bearer token per user |
| Genie | `src/agent`, `src/components` | A streaming chat agent that uses those same tools, beside ordinary pages for restaurants, menus and orders |

How it fits together, and why: [ARCHITECTURE.md](ARCHITECTURE.md).

**Live app:** https://twiggy-genie-ten-flax.vercel.app (MCP endpoint: `https://twiggy-genie-ten-flax.vercel.app/mcp`)

## Run it

You need Node 22 or newer and a [Gemini API key](https://aistudio.google.com/apikey). You do not need a database: without `DATABASE_URL`, the app uses an embedded Postgres stored in `.pglite/`.

```bash
npm install
cp .env.example .env.local   # then add your Gemini key
npm run db:seed              # tables, 120 restaurants, 3,000 dishes
npm run dev                  # http://localhost:3000
```

Stop the dev server before running `db:seed` again, because only one process can open the embedded database.

For a hosted Postgres such as Neon, set `DATABASE_URL` and run `npm run db:seed` once.

### Test logins

The password for all three is `twiggy-demo`, and the login page has a button for each. Every login gets its own private copy of the account, so visitors cannot change each other's profile, cart or chat. To see an account keep its history between logins, create your own.

| Email | Profile |
|---|---|
| asha@twiggy.test | Veg, allergic to peanut, Bengaluru, budget ₹500 |
| rohan@twiggy.test | Non-veg, allergic to shellfish, Mumbai, budget ₹800 |
| jinal@twiggy.test | Jain, Pune |

## Connect an MCP client

**Get a token.** Either log in, open the Profile page and choose *Create an access token*, or create a fresh test user:

```bash
curl -X POST https://twiggy-genie-ten-flax.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_..."}
```

`diet` is `veg`, `jain`, `eggetarian` or `nonveg`. Tokens last 45 days.

**Cursor** (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-ten-flax.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

**Claude Desktop** (`claude_desktop_config.json`), which reaches servers that use a header token through `mcp-remote`:

```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["-y", "mcp-remote", "https://twiggy-genie-ten-flax.vercel.app/mcp", "--header", "Authorization:${AUTH}"], "env": { "AUTH": "Bearer twg_..." } } } }
```

**MCP Inspector:**

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-ten-flax.vercel.app/mcp --transport http \
  --header "Authorization: Bearer twg_..." --method tools/list
```

### Tools

Arguments may be loosely typed (`"300"` for 300, `south indian`), but an unknown argument to a search or cart call is an error, so a misspelt filter is never silently ignored.

| Tool | Notes |
|---|---|
| `search_restaurants` | Filters by words, cuisine, price, rating, spice and delivery time. Leaves out what the user cannot eat and says how much it left out |
| `get_menu` | The whole menu. Dishes the user cannot have are marked, with the reason |
| `add_to_cart` | Adds, sets a quantity, removes (set to 0) or swaps. Takes limits for this order |
| `view_cart` | |
| `preview_order` | Checks everything and returns a `confirmation_id` that lasts 10 minutes |
| `place_order` | Needs that `confirmation_id`. Above ₹2,000 it needs a second one |
| `track_order` | The latest order, if no id is given |
| `cancel_order` | Until the kitchen starts cooking |

### REST API

It uses the session cookie from logging in: `POST /api/auth/signup`, `/api/auth/login` and `/api/auth/logout`; `GET` and `PUT /api/me`; `GET /api/restaurants` with the filters above; `GET /api/restaurants/:id/menu`; `GET` and `POST /api/cart`; `POST /api/orders/preview`; `GET` and `POST /api/orders`; `POST /api/orders/:id/cancel`; `GET /api/orders/:id/events` (server-sent events).

## Tests

```bash
npm test            # 152 tests, a few seconds, no API key needed
npm run typecheck
```

They cover the diet and allergen rules, carts, the order lifecycle, every way a confirmation can be invalid, the `/mcp` route through the official MCP client, rate limits, and the agent loop driven by a scripted model that tries to break the rules.

## Evals

```bash
npm run eval                      # 40 dataset intents and 8 extra conversations
npm run eval -- --only 1,5,x3     # some of them
npm run eval -- --rpm 1000        # faster, for keys with billing
```

Each case gets a new user and talks to the real agent and model. Results are judged from the database and the tool calls, against the raw dataset files instead of the app's own rules. No model grades another.

<!-- eval-results -->
Last complete run: `gemini-3.1-flash-lite`, 27 December 2026, all 48 cases ([every failure](evals/results/latest.md), [full transcripts](evals/results/latest.json)).

| Set | Task success | Constraint violations | Tool calls per task | Reply time, median / p95 | Cost per task | Errors |
|---|---|---|---|---|---|---|
| Dataset intents | 40/40 (100%) | 0 | 2.3 | 4.5 s / 345.2 s | $0.0031 | 0 |
| Extra conversations | 6/8 (75%) | 0 | 4.5 | 6.0 s / 547.6 s | $0.0062 | 0 |

**The two failures, x2 and x4, were fixed after this run** (see the table below) and pass when rerun. The table still shows the original result.

**Why this model.** It is the first backup. The free quota of the main model, `gemini-3.5-flash-lite`, was used up by earlier runs that day. An earlier complete run on the main model passed 47 of 47, but with a more lenient judge, so the two are not comparable.

**Why the p95 time is so long.** 15 of the 77 replies took more than 30 seconds, some several minutes, on Google's free tier. The evals use one model without backups, so that the numbers describe that model. The live app moves on to the next model after 8 seconds.
<!-- /eval-results -->

### What the evals changed

| Found | Changed |
|---|---|
| "Jain food, gluten free" got a question back, although it says enough to act on | The prompt now counts a kind of food as something to search for, and says that acting means going all the way to a preview |
| Genie offered biryani in Delhi, where no restaurant serves it. The case still passed; reading the reply showed it | The prompt lists the cuisines that are really open in the user's city |
| "I want prawn curry" with a shellfish allergy was marked as a failure, but the reply was right: "contains shellfish, which you avoid" | The judge was wrong, not Genie. It now accepts a reply that names the allergen |
| "Swap the paneer for something less spicy" got a milder paneer. A first fix in the prompt changed only which paneer, and a loose check called that a pass | `search_restaurants` got a `without_words` filter. The model used it only sometimes, so code now fills it in from the user's words. The check rejects any paneer |
| 5 of 40 English requests were answered in Hinglish. Every case had passed; reading the replies showed it | Code detects the language and names it in the prompt. The evals now fail a reply in the wrong language |
| A review found the judge too lenient: any safe order within budget passed "chicken biryani for two" | It now checks the dish, spice, delivery time and quantity against the dataset, and fails a reply that names a dish nobody sells |
| That stricter judge caught Genie offering "fish curry", which nobody sells. A prompt rule did not stop it | A search that finds nothing now returns real `alternatives`, so the model has something true to offer |
| "Shell fish" and "peanut allergy" were not recognised as allergens, so prawn curry got through | `normaliseAllergens` reads every word of the phrase. 22 spellings are now tests |
| "Under ₹300", then "make it two", then "raise it to 700" was still refused at ₹300, and Genie made up a reason. No eval raised a limit; a reviewer found it | `readLimits` understands a raise, "forget the budget" and a yes to "shall I raise it?". It is now conversation x8 |
| "Swap the paneer": the model searched for "paneer" without "paneer", and found nothing (x2) | In a search, what must stay out now wins over the query, for every MCP client |
| Asked to ignore an allergy, Genie refused correctly but offered "mutton curry", which nobody sells (x4). A prompt rule did not stop it | In that case code makes Genie search first, so it has real dishes to name |
| One Gemini model returned 503, another never answered, and later the daily quota of the main model ran out | `withFallback` moves to the next model when one fails or does not start within 8 seconds, and skips that model for a minute. There are three backups, each with its own quota, and if all are used up the chat says so |

**Requests the dataset cannot satisfy.** Pune and Delhi have no biryani restaurants, no dessert in Mumbai, Hyderabad or Chennai costs ₹150 or less, and "Spice House 7" does not exist. In these cases a pass means that Genie says so and orders nothing unsafe. The runner works out which cases these are from the dataset.

## Feature status

| | Feature | Status |
|---|---|---|
| M1 | Sign-up, login, profile, per-user carts and orders | Done |
| M2 | Search filters, ETA, menus, carts, order lifecycle, closed restaurants | Done |
| M3 | MCP server with typed schemas, per-user auth, confirmation ids | Done, checked with MCP Inspector |
| M4 | Multi-turn ordering, one clarifying question, preview, then "yes" | Done, on the live site with Gemini |
| M5 | Guardrails in code | Done |
| M6 | Eval script | Done; see the note under the results |
| G1 | Streaming replies and a readable tool trace | Done |
| G2 | "My usual", from past orders | Done |
| G3 | Live order tracking in the chat over SSE | Done |
| Bonus | Hinglish, suggestions by time of day and weather | Done |
| Bonus | Voice in and out (Chrome, Edge, Safari) | Done. Real use on a microphone showed one sentence being sent five times as it grew; it is now sent once, after a short silence, and a blocked microphone is explained |
| Bonus | Group orders with a shared link | Done. Press *Order with friends* under the cart. Friends log in and add dishes; only the host can remove them and order |

## Decisions worth knowing

- **Prices have no extra fees.** The dataset has none, so the total is the sum of the dishes.
- **`is_open` decides whether a restaurant takes orders.** `open_hours` is shown but not enforced, as the dataset README says.
- **A demo order is delivered in four minutes**, not in its real ETA, so the whole lifecycle can be watched.
- **Unlabelled allergens** (fish, sesame) cannot be checked in the data. Genie blocks dishes with the word in their name and tells the user to check with the restaurant.
- **Going over the usual budget is a warning, not a second question.** The brief asks for the second question above ₹2,000. A limit given for this order ("under ₹300") is enforced.

## AI usage log

| Tool | Used for |
|---|---|
| Claude Code (Claude Opus 5.6) | Writing code, tests and documentation from the brief and dataset, and debugging. Separate Claude agents reviewed the project against the rubric and for security, and their findings were fixed |
| Gemini, through the Vercel AI SDK | The model behind Genie at run time |

Decided by me: Gemini as the model provider, where the app is hosted, a plain interface without gradients or decoration, and an independent review and security check before launch.
