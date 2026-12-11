import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { createFromDocument, documentTypeSchema } from "@/server/services/documents";

const schema = z.object({ type: documentTypeSchema });

export const POST = handler<{ id: string }>(["Patron"], async ({ req, db, actor, params }) => {
  const { type } = await readBody(req, schema);
  return createFromDocument(db, actor, params.id, type);
});
