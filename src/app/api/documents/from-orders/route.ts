import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { createFromOrders, documentTypeSchema, itemsFromOrders } from "@/server/services/documents";

const schema = z.object({ orderIds: z.array(z.string()).min(1), type: documentTypeSchema, preview: z.boolean().optional() });

export const POST = handler(["Patron"], async ({ req, db, actor }) => {
  const { orderIds, type, preview } = await readBody(req, schema);
  if (preview) return itemsFromOrders(db, orderIds);
  return createFromOrders(db, actor, orderIds, type);
});
