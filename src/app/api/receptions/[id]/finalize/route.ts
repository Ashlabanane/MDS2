import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { finalizeReception, receptionItemSchema } from "@/server/services/receptions";

const schema = z.object({ items: z.array(receptionItemSchema).optional() });

export const POST = handler<{ id: string }>("staff", async ({ req, db, actor, notify, params }) => {
  const { items } = await readBody(req, schema);
  return finalizeReception(db, actor, notify, params.id, items);
});
