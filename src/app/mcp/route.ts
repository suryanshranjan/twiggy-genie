import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CommerceError } from "@/commerce/errors";
import { userForToken } from "@/commerce/users";
import { limit } from "@/lib/rate-limit";
import { createTwiggyServer } from "@/mcp/server";

const MAX_BODY = 100_000;
const MAX_BATCH = 10;

const CORS = {
  "Access-Control-Allow-Origin": "*", // safe: access needs a bearer token, never a cookie
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id",
};

const refuse = (status: number, message: string, headers: Record<string, string> = {}, code = -32001) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status, headers: { ...CORS, ...headers } });

/** Stateless: each request gets its own server for the token's user, so any instance can answer any request. */
export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const user = await userForToken(token, "mcp");
  if (!user) return refuse(401, "Missing, wrong or expired bearer token.", { "WWW-Authenticate": "Bearer" });

  const text = await request.text();
  if (text.length > MAX_BODY) return refuse(413, "The request is too large.");
  let message: unknown;
  // Some clients send null for an argument they leave out. Dropping nulls makes that the same as leaving it out.
  try { message = JSON.parse(text, (_, value) => (value === null ? undefined : value)); } catch { return refuse(400, "The body must be valid JSON.", {}, -32700); }
  const calls = Array.isArray(message) ? message.length : 1;
  if (calls > MAX_BATCH) return refuse(400, `Send at most ${MAX_BATCH} calls at once.`, {}, -32600);
  try { await limit("mcpCallsPerUser", user.id, calls); } catch (error) {
    if (error instanceof CommerceError) return refuse(429, error.message, { "Retry-After": "60" });
    throw error;
  }

  const server = createTwiggyServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  // The answer is always JSON, so clients that do not also list event-stream in Accept are served too.
  const headers = new Headers(request.headers);
  headers.set("Accept", "application/json, text/event-stream");
  const response = await transport.handleRequest(new Request(request.url, { method: "POST", headers }), { parsedBody: message });
  for (const [name, value] of Object.entries(CORS)) response.headers.set(name, value);
  return response;
}

// Without sessions there is no server-to-client stream to open or close.
export const GET = () => refuse(405, "Use POST.", { Allow: "POST" });
export const DELETE = GET;
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
