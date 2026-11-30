import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { demandProduct } from "@/server/services/receptions";

const schema = z.object({ quantity: z.number().positive("Quantité invalide.") });

export const POST = handler<{ id: string }>("staff", async ({ req, db, actor, params }) => {
  const { quantity } = await readBody(req, schema);
  return demandProduct(db, actor, params.id, quantity);
});
