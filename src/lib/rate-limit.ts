import { CommerceError } from "@/commerce/errors";
import { getDb } from "@/db/client";

const HOUR = 3600, DAY = 86400;

/** How often something may happen: at most `max` times in `seconds`. */
const LIMITS = {
  chatPerUser: { max: 20, seconds: 60 },
  chatPerAddress: { max: 200, seconds: DAY },
  chatTotal: { max: 1500, seconds: DAY }, // accounts are free, so only a total really caps the Gemini bill
  loginPerAddress: { max: 60, seconds: HOUR },
  loginPerEmail: { max: 20, seconds: HOUR },
  testLoginPerAddress: { max: 500, seconds: HOUR }, // their password is public, so there is nothing to guess; an office may share one address
  signUpPerAddress: { max: 30, seconds: HOUR },
  evalTokenPerAddress: { max: 120, seconds: 60 },
  groupAddsPerUser: { max: 30, seconds: 60 },
  mcpCallsPerUser: { max: 300, seconds: 60 },
} as const;

/**
 * Counts one use and refuses it if the limit is reached. The count lives in Postgres because each server instance
 * has its own memory. One statement does the reading and the writing, so parallel requests cannot slip through.
 */
export async function limit(name: keyof typeof LIMITS, who = "all", uses = 1) {
  const { max, seconds } = LIMITS[name];
  const [{ count }] = await (await getDb()).query<{ count: number }>(
    `INSERT INTO rate_limits AS r (key, count, resets_at) VALUES ($1, $2, now() + make_interval(secs => $3))
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN r.resets_at < now() THEN $2 ELSE r.count + $2 END,
       resets_at = CASE WHEN r.resets_at < now() THEN EXCLUDED.resets_at ELSE r.resets_at END
     RETURNING count`, [`${name}:${who}`, uses, seconds]);
  if (count > max) throw new CommerceError("TOO_MANY_REQUESTS", "Too many requests. Please wait a little and try again.");
}

/** The caller's IP address. Vercel sets this header itself, so a client cannot fake it there. */
export const addressOf = (request: Request) => request.headers.get("x-real-ip") ?? "local";
