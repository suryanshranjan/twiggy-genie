import { cookies } from "next/headers";
import { z } from "zod";
import { CommerceError, type ErrorCode } from "@/commerce/errors";
import { DIETS } from "@/commerce/safety";
import { TOKEN_DAYS, issueToken, userForToken, type User } from "@/commerce/users";

export const SESSION_COOKIE = "twiggy_session";

const DIET_WORDS: Record<string, string> = { vegetarian: "veg", nonvegetarian: "nonveg", egg: "eggetarian", eggitarian: "eggetarian" };
/** Accepts "Non-Veg" and "vegetarian" as well as the four exact names. */
function readDiet(value: unknown) {
  if (typeof value !== "string") return value;
  const word = value.toLowerCase().replace(/[^a-z]/g, "");
  return DIET_WORDS[word] ?? word;
}

/** A profile from a form or a program. Forgiving about spelling and types, strict about the result. */
export const profileSchema = z.object({
  diet: z.preprocess(readDiet, z.enum(DIETS)),
  allergens: z.preprocess((v) => (typeof v === "string" ? v.split(",") : v ?? []), z.array(z.string().max(40)).max(20)),
  city: z.string().max(60),
  area: z.string().max(60).optional(),
  address: z.string().max(200).optional(),
  budget: z.preprocess((v) => (v === "" || Number(v) === 0 ? null : typeof v === "string" ? Number(v) : v), z.number().positive().max(1_000_000).transform(Math.round).nullish()),
});

class NotSignedIn extends Error {}

export async function currentUser(): Promise<User | null> {
  return userForToken((await cookies()).get(SESSION_COOKIE)?.value, "session");
}
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) throw new NotSignedIn();
  return user;
}

export async function startSession(userId: string) {
  (await cookies()).set(SESSION_COOKIE, await issueToken(userId, "session"), {
    httpOnly: true, // page scripts cannot read it
    sameSite: "lax", // other sites cannot make requests with it
    secure: process.env.NODE_ENV === "production",
    path: "/", maxAge: TOKEN_DAYS.session * 86400,
  });
}

const HTTP_STATUS: Partial<Record<ErrorCode, number>> = { NOT_FOUND: 404, INVALID_INPUT: 400, TOO_MANY_REQUESTS: 429 };

/** One plain sentence per problem. Messages we wrote ourselves stand alone; zod's own need the field name. */
const explain = (error: z.ZodError) => error.issues.map((i) =>
  /^(Invalid|Too|Unrecognized)/.test(i.message) && i.path.length ? `${i.path.join(".")}: ${i.message}.` : i.message).join(" ");

/** Runs a route and turns the errors we expect into clear JSON responses. */
export async function route(work: () => Promise<object>): Promise<Response> {
  try {
    const result = await work();
    return result instanceof Response ? result : Response.json(result);
  } catch (error) {
    if (error instanceof NotSignedIn) return Response.json({ error: "NOT_SIGNED_IN", message: "Please log in." }, { status: 401 });
    if (error instanceof CommerceError) return Response.json({ error: error.code, message: error.message }, { status: HTTP_STATUS[error.code] ?? 409 });
    if (error instanceof z.ZodError) return Response.json({ error: "INVALID_INPUT", message: explain(error) }, { status: 400 });
    if (error instanceof SyntaxError) return Response.json({ error: "INVALID_INPUT", message: "The body must be valid JSON." }, { status: 400 });
    console.error(error);
    return Response.json({ error: "INTERNAL", message: "Something went wrong. Please try again." }, { status: 500 });
  }
}
