import { expect, test } from "vitest";
import { isClearYes } from "@/agent/consent";
import { logIn, replaceMcpToken, signUp, updateProfile, userForToken } from "@/commerce/users";
import { limit } from "@/lib/rate-limit";
import { POST as mcp } from "@/app/mcp/route";
import { newUser } from "./helpers";

test("a long message cannot freeze the yes check", () => {
  const started = performance.now();
  expect(isClearYes("haanji".repeat(160) + "x")).toBe(false);
  expect(performance.now() - started).toBeLessThan(100);
});

test("each test login gets its own copy, so visitors cannot change each other's profile", async () => {
  const first = await logIn("asha@twiggy.test", "twiggy-demo");
  await updateProfile(first.id, { diet: "nonveg", allergens: [], city: "Delhi" });
  const second = await logIn("asha@twiggy.test", "twiggy-demo");
  expect(second.id).not.toBe(first.id);
  expect(second).toMatchObject({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
  await expect(logIn("asha@twiggy.test", "wrong")).rejects.toThrow("Wrong email or password");
});

test("a wrong password and an unknown email give the same answer", async () => {
  await signUp("known@example.test", "Known", "a-good-password", { diet: "veg", allergens: [], city: "Pune" });
  for (const email of ["known@example.test", "unknown@example.test"]) {
    await expect(logIn(email, "wrong-password")).rejects.toThrow("Wrong email or password.");
  }
});

test("a limit holds when requests arrive together", async () => {
  const results = await Promise.allSettled(Array.from({ length: 25 }, () => limit("chatPerUser", "burst")));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(20);
});

test("a new MCP token revokes the old one", async () => {
  const user = await newUser();
  const old = await replaceMcpToken(user.id);
  const current = await replaceMcpToken(user.id);
  expect(await userForToken(old, "mcp")).toBeNull();
  expect((await userForToken(current, "mcp"))?.id).toBe(user.id);
});

test("the MCP endpoint refuses oversized, broken and huge batch requests", async () => {
  const token = await replaceMcpToken((await newUser()).id);
  const send = async (body: string) => (await mcp(new Request("http://test/mcp", {
    method: "POST", body,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
  }))).status;
  const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  expect(await send(JSON.stringify(list))).toBe(200);
  expect(await send("x".repeat(100_001))).toBe(413);
  expect(await send("{broken")).toBe(400);
  expect(await send(JSON.stringify(Array(11).fill(list)))).toBe(400);
});
