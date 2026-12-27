import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { userForToken } from "@/commerce/users";
import { createTwiggyServer } from "@/mcp/server";

const CORS = {
  "Access-Control-Allow-Origin": "*", // safe: access needs a bearer token, never a cookie
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id",
};

const refuse = (status: number, message: string, headers: Record<string, string> = {}) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message } }, { status, headers: { ...CORS, ...headers } });

/** Stateless: each request gets its own server for the token's user, so any instance can answer any request. */
export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const user = await userForToken(token, "mcp");
  if (!user) return refuse(401, "Missing, wrong or expired bearer token.", { "WWW-Authenticate": "Bearer" });

  const server = createTwiggyServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const response = await transport.handleRequest(request);
  for (const [name, value] of Object.entries(CORS)) response.headers.set(name, value);
  return response;
}

// Without sessions there is no server-to-client stream to open or close.
export const GET = () => refuse(405, "Use POST.", { Allow: "POST" });
export const DELETE = GET;
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
