import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readBody, HttpError } from "@/server/http";
import { authenticate } from "@/server/services/users";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/session";
import type { SessionInfo } from "@/lib/types";

const schema = z.object({ username: z.string().min(1), password: z.string().min(1) });

export const POST = handler("public", async ({ req, db }) => {
  const { username, password } = await readBody(req, schema);
  const user = await authenticate(db, username, password);
  if (!user) throw new HttpError(401, "Identifiant ou mot de passe incorrect.");
  const session: SessionInfo = { role: user.role, userId: user.id, displayName: user.displayName };
  const res = NextResponse.json({ session });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(session), sessionCookieOptions(req.nextUrl.protocol === "https:"));
  return res;
});
