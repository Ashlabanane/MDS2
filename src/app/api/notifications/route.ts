import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { listNotifications, markNotificationsRead } from "@/server/services/notifications";

export const GET = handler("any", async ({ db, session }) => listNotifications(db, session!));

const schema = z.object({ ids: z.array(z.string()).optional() });

export const POST = handler("any", async ({ req, db, session }) => {
  const { ids } = await readBody(req, schema);
  await markNotificationsRead(db, session!, ids);
  return { ok: true };
});
