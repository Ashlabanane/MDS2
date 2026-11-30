import { sql } from "drizzle-orm";
import { handler } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = handler("public", async ({ db }) => {
  await db.execute(sql`select 1`);
  return { ok: true, time: new Date().toISOString() };
});
