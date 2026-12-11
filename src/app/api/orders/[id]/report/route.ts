import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { reportOrderItem } from "@/server/services/orders";

const schema = z.object({ productId: z.string(), orderAsUnits: z.boolean().optional() });

export const POST = handler<{ id: string }>("staff", async ({ req, db, actor, params }) =>
  reportOrderItem(db, actor, params.id, await readBody(req, schema)),
);
