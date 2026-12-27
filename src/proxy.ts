import { NextResponse, type NextRequest } from "next/server";

/** Refuses changes sent by a page on another site. Tools without a browser send no Origin header and pass. */
export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin");
  const changesSomething = !["GET", "HEAD", "OPTIONS"].includes(request.method);
  if (changesSomething && origin && URL.parse(origin)?.host !== request.headers.get("host")) {
    return NextResponse.json({ error: "INVALID_INPUT", message: "This request came from another site." }, { status: 403 });
  }
}

// Only routes that use the session cookie. /mcp and /api/eval/token do not.
export const config = { matcher: ["/api/((?!eval/).*)"] };
