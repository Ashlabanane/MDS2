import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { setOrderPrepared } from "@/server/services/orders";

const schema = z.object({ productId: z.string(), prepared: z.boolean() });

export const POST = handler<{ id: string }>("staff", async ({ req, db, params }) => {
  const { productId, prepared } = await readBody(req, schema);
  return { preparedItems: await setOrderPrepared(db, params.id, productId, prepared) };
});
