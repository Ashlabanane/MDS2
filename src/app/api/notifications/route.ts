import { z } from "zod";
import { handler, jsonWithEtag, readBody } from "@/server/http";
import { listNotifications, markNotificationsRead, notificationsVersion } from "@/server/services/notifications";

// Interrogé toutes les 30 s par la cloche : 304 sans relire la base tant que rien n'a changé.
export const GET = handler("any", async ({ req, db, session }) =>
  jsonWithEtag(req, await notificationsVersion(db, session!), () => listNotifications(db, session!)),
);

const schema = z.object({ ids: z.array(z.string()).optional() });

export const POST = handler("any", async ({ req, db, session }) => {
  const { ids } = await readBody(req, schema);
  await markNotificationsRead(db, session!, ids);
  return { ok: true };
});
