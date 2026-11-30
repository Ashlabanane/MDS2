import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { finalizeDocument } from "@/server/services/documents";

const schema = z.object({ saveCustomPrices: z.boolean().optional() });

export const POST = handler<{ id: string }>(["Patron"], async ({ req, db, actor, params }) =>
  finalizeDocument(db, actor, params.id, await readBody(req, schema)),
);
