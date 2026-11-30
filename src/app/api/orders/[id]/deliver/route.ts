import { z } from "zod";
import { handler, readBody, forbidden } from "@/server/http";
import { deliverOrder, orderItemSchema } from "@/server/services/orders";

const schema = z.object({ force: z.boolean().optional(), items: z.array(orderItemSchema).optional() });

export const POST = handler<{ id: string }>("staff", async ({ req, db, actor, notify, params }) => {
  const body = await readBody(req, schema);
  if (body.force && actor.role !== "Patron") throw forbidden("Seul le Patron peut forcer une livraison.");
  return deliverOrder(db, actor, notify, params.id, body);
});
