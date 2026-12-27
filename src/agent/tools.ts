import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { dynamicTool, jsonSchema, type ToolSet } from "ai";
import type { Limits } from "@/commerce/cart";
import type { User } from "@/commerce/users";
import { createTwiggyServer } from "@/mcp/server";
import { applyLimits } from "./limits";

export interface ToolCallRecord { tool: string; input: Record<string, unknown>; output: Record<string, unknown>; failed: boolean }

/**
 * Genie is an ordinary MCP client of the Twiggy server. It talks to it in memory instead of over HTTP,
 * which saves a network round trip per call but runs the same tools, schemas and checks.
 *
 * Two arguments are not left to the model:
 *  - the limits the user stated, and a dish they are swapping out, are added to searches and cart changes;
 *  - place_order always uses the confirmation the user just said yes to.
 */
export async function connectTools(user: User, limits: Limits, swappedOut: string | undefined, confirmedId: string | null) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "genie", version: "1.0.0" });
  await createTwiggyServer(user).connect(serverSide);
  await client.connect(clientSide);

  const calls: ToolCallRecord[] = [];
  const tools: ToolSet = {};
  for (const { name, description, inputSchema } of (await client.listTools()).tools) {
    tools[name] = dynamicTool({
      description,
      inputSchema: jsonSchema(inputSchema as Parameters<typeof jsonSchema>[0]),
      execute: async (rawInput) => {
        const input = name === "place_order"
          ? { confirmation_id: confirmedId ?? "" }
          : applyLimits(name, (rawInput ?? {}) as Record<string, unknown>, limits, swappedOut);
        const result = (await client.callTool({ name, arguments: input })) as CallToolResult;
        const text = result.content[0]?.type === "text" ? result.content[0].text : "";
        const output = readJson(text);
        calls.push({ tool: name, input, output, failed: result.isError === true });
        return output;
      },
    });
  }
  return { tools, calls, close: () => client.close() };
}

function readJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text);
  } catch {
    return { error: "INVALID_INPUT", message: text }; // the SDK reports schema errors as plain text
  }
}

/**
 * The confirmation id the user may say yes to in their next message: the one from the last preview, or the
 * second one for an expensive order. Changing the cart after a preview cancels it.
 */
export function pendingConfirmation(calls: ToolCallRecord[]): string | null {
  let pending: string | null = null;
  for (const { tool, output, failed } of calls) {
    if (tool === "add_to_cart" && !failed) pending = null;
    if ((tool === "preview_order" || tool === "place_order") && !failed) pending = (output.confirmation_id as string) ?? null;
  }
  return pending;
}
