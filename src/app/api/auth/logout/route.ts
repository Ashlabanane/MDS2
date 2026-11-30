import { NextResponse } from "next/server";
import { handler } from "@/server/http";
import { SESSION_COOKIE } from "@/server/auth/session";

export const POST = handler("public", async () => {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
