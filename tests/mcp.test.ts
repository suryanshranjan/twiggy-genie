// Runs the official MCP client against the real /mcp route handler.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, test } from "vitest";
import { POST as createToken } from "@/app/api/eval/token/route";
import { POST as mcp } from "@/app/mcp/route";
import { findDishes } from "./helpers";

async function getToken(profile: object): Promise<string> {
  const response = await createToken(new Request("http://test/api/eval/token", { method: "POST", body: JSON.stringify(profile) }));
  return (await response.json()).token;
}

async function connectClient(profile: object) {
  const token = await getToken(profile);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://test/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (url, init) => (init?.method === "POST" ? mcp(new Request(url, init)) : new Response(null, { status: 405 })),
  }));
  return client;
}

async function connect(profile: object) {
  const client = await connectClient(profile);
  return async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const [first] = result.content as { text: string }[];
    return { failed: result.isError === true, ...JSON.parse(first.text) };
  };
}

test("exposes exactly the eight tools, each with input and output schemas", async () => {
  const client = await connectClient({ diet: "veg", allergens: [], city: "Pune", budget: 500 });
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(
    ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"]);
  expect(tools.every((t) => t.inputSchema && t.outputSchema && t.description)).toBe(true);
});

test("refuses a missing or wrong token", async () => {
  for (const headers of [new Headers(), new Headers({ Authorization: "Bearer twg_wrong" })]) {
    expect((await mcp(new Request("http://test/mcp", { method: "POST", headers, body: "{}" }))).status).toBe(401);
  }
});

test("rejects a bad eval profile", async () => {
  const response = await createToken(new Request("http://test", { method: "POST", body: JSON.stringify({ diet: "keto" }) }));
  expect(response.status).toBe(400);
});

test("orders from search to cancellation", async () => {
  const call = await connect({ diet: "veg", allergens: ["Peanuts"], city: "Bengaluru", budget: 2000 });
  const found = await call("search_restaurants", { min_spice: 4, max_price: 300 });
  const dish = found.restaurants[0].dishes[0];
  expect((await call("add_to_cart", { dish_id: dish.dish_id, max_total: 300 })).total).toBe(dish.price);
  expect((await call("view_cart")).items).toHaveLength(1);
  const preview = await call("preview_order");
  expect((await call("place_order", { confirmation_id: "made-up" })).error).toBe("CONFIRMATION_INVALID");
  const placed = await call("place_order", { confirmation_id: preview.confirmation_id });
  expect(placed.status).toBe("PLACED");
  expect((await call("track_order")).status).toBe("PLACED");
  expect((await call("cancel_order", { order_id: placed.order_id })).status).toBe("CANCELLED");
});

test("place_order without a confirmation id is rejected", async () => {
  const token = await getToken({ diet: "veg" });
  const response = await mcp(new Request("http://test/mcp", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "place_order", arguments: {} } }),
  }));
  expect(JSON.stringify(await response.json())).toMatch(/confirmation_id/);
});

test("the server blocks allergens even when the client asks directly", async () => {
  const call = await connect({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai" });
  const [prawns] = await findDishes({ city: "Chennai", has: "shellfish" });
  expect(await call("add_to_cart", { dish_id: prawns.id })).toMatchObject({ failed: true, error: "ALLERGEN_BLOCKED" });
  expect((await call("get_menu", { restaurant_id: prawns.restaurant_id })).dishes.find((d: { dish_id: string }) => d.dish_id === prawns.id).orderable).toBe(false);
});

test("the token endpoint understands common spellings and types", async () => {
  for (const profile of [{ diet: "VEG" }, { diet: "Non-Veg" }, { diet: "vegetarian" }, { diet: "veg", budget: "500" }, { diet: "veg", budget: 0 },
    { diet: "veg", allergens: null }, { diet: "veg", allergens: "peanut, soy" }, { diet: "veg", budget: null, city: "Bangalore" }]) {
    expect(await getToken(profile), JSON.stringify(profile)).toMatch(/^twg_/);
  }
});

test("tool arguments may be loosely typed, but an unknown one is an error", async () => {
  const client = await connectClient({ diet: "nonveg", allergens: [], city: "Bengaluru" });
  const search = async (args: Record<string, unknown>) => client.callTool({ name: "search_restaurants", arguments: args });
  const loose = await search({ cuisine: "south indian", max_price: "300", min_rating: null, query: "spicy", city: "bangalore" });
  expect(loose.structuredContent).toMatchObject({ applied_filters: { cuisine: "South Indian", max_price: 300, min_spice: 4 } });
  expect((loose.structuredContent as { total_restaurants: number }).total_restaurants).toBeGreaterThan(0);
  expect((await search({ veg: true })).isError).toBe(true);
  expect((await search({ city: "Delhi" })).isError).toBe(true);
});

test("the published schemas still tell a client the types", async () => {
  const { tools } = await (await connectClient({ diet: "veg" })).listTools();
  const input = tools.find((t) => t.name === "search_restaurants")!.inputSchema;
  expect(input.properties).toMatchObject({ max_price: { type: "number" }, cuisine: { enum: expect.arrayContaining(["Biryani"]) } });
  expect(input.required ?? []).toEqual([]);
  expect(tools.find((t) => t.name === "add_to_cart")!.inputSchema.required).toEqual(["dish_id"]);
});
