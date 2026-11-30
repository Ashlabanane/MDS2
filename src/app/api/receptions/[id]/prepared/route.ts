import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { setReceptionPrepared } from "@/server/services/receptions";

const schema = z.object({ productId: z.string(), prepared: z.boolean() });

export const POST = handler<{ id: string }>("staff", async ({ req, db, params }) => {
  const { productId, prepared } = await readBody(req, schema);
  return { preparedItems: await setReceptionPrepared(db, params.id, productId, prepared) };
});
