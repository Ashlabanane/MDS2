import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readBody, HttpError } from "@/server/http";
import { findClientByProCode } from "@/server/services/clients";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/session";
import type { SessionInfo } from "@/lib/types";

const schema = z.object({ code: z.string().min(1) });

export const POST = handler("public", async ({ req, db }) => {
  const { code } = await readBody(req, schema);
  const client = await findClientByProCode(db, code);
  if (!client) throw new HttpError(401, "Code d'accès inconnu.");
  const session: SessionInfo = { role: "Pro", clientId: client.id, displayName: client.name };
  const res = NextResponse.json({ session });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(session), sessionCookieOptions(req.nextUrl.protocol === "https:"));
  return res;
});
