import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { archiveOldOrders } from "@/server/services/orders";
import { getSettings } from "@/server/services/settings";

const schema = z.object({ days: z.number().int().min(0).optional() });

export const POST = handler(["Patron"], async ({ req, db }) => {
  const { days } = await readBody(req, schema);
  const archived = await archiveOldOrders(db, days ?? (await getSettings(db)).archiveAfterDays);
  return { archived };
});
