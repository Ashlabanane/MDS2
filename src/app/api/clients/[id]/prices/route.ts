import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { mergeCustomPrices } from "@/server/services/clients";

const schema = z.object({ prices: z.record(z.string(), z.number().finite()) });

export const POST = handler<{ id: string }>(["Patron"], async ({ req, db, params }) => {
  const { prices } = await readBody(req, schema);
  await mergeCustomPrices(db, params.id, prices);
  return { ok: true };
});
