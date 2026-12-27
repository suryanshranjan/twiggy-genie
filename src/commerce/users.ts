import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getDb, type Queryable } from "@/db/client";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "./demo-accounts";
import { CommerceError } from "./errors";
import { CITIES, findCity, type Point } from "./places";
import { normaliseAllergens, type Diet } from "./safety";

export interface User extends Point {
  id: string; email: string; name: string; diet: Diet; allergens: string[]; budget: number | null; city: string; address: string;
}
export interface ProfileInput {
  diet: Diet; allergens: string[]; budget?: number | null; city: string; area?: string; address?: string;
}

const USER_COLUMNS = "id, email, name, diet, allergens, budget, city, address, lat, lng";
const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scryptAsync(password, salt, 64)).toString("hex")}`;
}
async function passwordMatches(password: string, stored: string) {
  const [salt, hash] = stored.split(":").map((part) => Buffer.from(part, "hex"));
  return timingSafeEqual(hash, await scryptAsync(password, salt, 64));
}

/** Turns what the user typed into the columns we store: city spelling, coordinates, allergen labels. */
function resolveProfile(input: ProfileInput) {
  const city = findCity(input.city);
  if (!city) throw new CommerceError("INVALID_INPUT", `Twiggy delivers in ${Object.keys(CITIES).join(", ")}.`);
  const area = CITIES[city].find((a) => a.area === input.area) ?? CITIES[city][0];
  return {
    diet: input.diet, allergens: normaliseAllergens(input.allergens), budget: input.budget ?? null, city,
    address: [input.address?.trim(), area.area, city].filter(Boolean).join(", "), lat: area.lat, lng: area.lng,
  };
}

async function insertUser(email: string, name: string, passwordHash: string | null, input: ProfileInput): Promise<User> {
  const p = resolveProfile(input);
  const [user] = await (await getDb()).query<User>(
    `INSERT INTO users (email, name, password_hash, diet, allergens, budget, city, address, lat, lng)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (email) DO NOTHING RETURNING ${USER_COLUMNS}`,
    [email, name, passwordHash, p.diet, p.allergens, p.budget, p.city, p.address, p.lat, p.lng]);
  if (!user) throw new CommerceError("INVALID_INPUT", "An account with this email already exists.");
  return user;
}

export const signUp = async (email: string, name: string, password: string, profile: ProfileInput) =>
  insertUser(email.trim().toLowerCase(), name.trim(), await hashPassword(password), profile);

export const createEvalUser = (profile: ProfileInput) =>
  insertUser(`eval-${randomUUID()}@eval.invalid`, "Eval user", null, profile);

/** Compared against when the email is unknown, so that both cases take equally long. */
const DUMMY_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;

export async function logIn(email: string, password: string): Promise<User> {
  // Test logins are public. Each one becomes a new private user, so visitors cannot change each other's profile or chats.
  const demo = DEMO_ACCOUNTS.find((d) => d.email === email.trim().toLowerCase());
  if (demo && password === DEMO_PASSWORD) return insertUser(`demo-${randomUUID()}@demo.invalid`, demo.name, null, demo.profile);

  const [row] = await (await getDb()).query<User & { password_hash: string | null }>(
    `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = $1`, [email.trim().toLowerCase()]);
  // One message for both cases, so the form does not reveal which emails have accounts.
  const matches = await passwordMatches(password, row?.password_hash ?? DUMMY_HASH);
  if (!row?.password_hash || !matches) {
    throw new CommerceError("INVALID_INPUT", "Wrong email or password.");
  }
  const { password_hash: _, ...user } = row;
  return user;
}

export async function updateProfile(userId: string, input: ProfileInput): Promise<User> {
  const p = resolveProfile(input);
  const [user] = await (await getDb()).query<User>(
    `UPDATE users SET diet = $2, allergens = $3, budget = $4, city = $5, address = $6, lat = $7, lng = $8
     WHERE id = $1 RETURNING ${USER_COLUMNS}`,
    [userId, p.diet, p.allergens, p.budget, p.city, p.address, p.lat, p.lng]);
  return user;
}

// Tokens are random and opaque. Only their hash is stored, so a leaked database gives no one access,
// and deleting the row signs the token out at once (a JWT would stay valid until it expired).
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const TOKEN_DAYS = { session: 14, mcp: 45 } as const;

export async function issueToken(userId: string, kind: keyof typeof TOKEN_DAYS): Promise<string> {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await (await getDb()).query(
    "INSERT INTO tokens (token_hash, user_id, kind, expires_at) VALUES ($1, $2, $3, now() + make_interval(days => $4))",
    [hashToken(token), userId, kind, TOKEN_DAYS[kind]]);
  return token;
}

export async function userForToken(token: string | undefined | null, kind: keyof typeof TOKEN_DAYS): Promise<User | null> {
  if (!token) return null;
  const columns = USER_COLUMNS.split(", ").map((c) => `u.${c}`).join(", ");
  const [user] = await (await getDb()).query<User>(
    `SELECT ${columns} FROM tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1 AND t.kind = $2 AND t.expires_at > now()`, [hashToken(token), kind]);
  return user ?? null;
}

export async function userById(id: string, db: Queryable): Promise<User | undefined> {
  return (await db.query<User>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]))[0];
}

/** One personal MCP token at a time: a new one replaces the old, which is also how to revoke a leaked one. */
export async function replaceMcpToken(userId: string): Promise<string> {
  await (await getDb()).query("DELETE FROM tokens WHERE user_id = $1 AND kind = 'mcp'", [userId]);
  return issueToken(userId, "mcp");
}

export const revokeToken = async (token: string) =>
  (await getDb()).query("DELETE FROM tokens WHERE token_hash = $1", [hashToken(token)]);
