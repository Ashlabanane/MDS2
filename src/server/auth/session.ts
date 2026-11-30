import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { SessionInfo } from "@/lib/types";
import { getDb } from "../db";
import { secrets } from "../db/schema";

export const SESSION_COOKIE = "mds_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 jours

type SessionPayload = SessionInfo & { exp: number };

let cachedSecret: string | undefined;

/** Secret de signature : variable d'environnement, sinon généré une fois et stocké en base. */
async function getSecret(): Promise<string> {
  if (cachedSecret) return cachedSecret;
  if (process.env.SESSION_SECRET) return (cachedSecret = process.env.SESSION_SECRET);
  const db = await getDb();
  const existing = await db.select().from(secrets).where(eq(secrets.key, "session"));
  if (existing[0]) return (cachedSecret = existing[0].value);
  const value = randomBytes(32).toString("base64url");
  await db.insert(secrets).values({ key: "session", value }).onConflictDoNothing();
  const saved = await db.select().from(secrets).where(eq(secrets.key, "session"));
  return (cachedSecret = saved[0].value);
}

function sign(data: string, secret: string) {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export async function createSessionToken(info: SessionInfo): Promise<string> {
  const payload: SessionPayload = { ...info, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE };
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${sign(data, await getSecret())}`;
}

export async function readSessionToken(token: string | undefined): Promise<SessionInfo | null> {
  if (!token) return null;
  const [data, signature] = token.split(".");
  if (!data || !signature) return null;
  const expected = Buffer.from(sign(data, await getSecret()));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString()) as SessionPayload;
    if (payload.exp < Date.now() / 1000) return null;
    const { exp: _exp, ...info } = payload;
    return info;
  } catch {
    return null;
  }
}

export function sessionCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: SESSION_MAX_AGE,
  };
}
