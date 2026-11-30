import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { deletePushSubscription, getVapidKeys, savePushSubscription } from "@/server/services/notifications";

export const GET = handler("any", async ({ db }) => ({ publicKey: (await getVapidKeys(db)).publicKey }));

const schema = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string(), auth: z.string() }),
});

export const POST = handler("any", async ({ req, db, session }) => {
  await savePushSubscription(db, session!, await readBody(req, schema));
  return { ok: true };
});

export const DELETE = handler("any", async ({ req, db }) => {
  const { endpoint } = await readBody(req, z.object({ endpoint: z.string() }));
  await deletePushSubscription(db, endpoint);
  return { ok: true };
});
