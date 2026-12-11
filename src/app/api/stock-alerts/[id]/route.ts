import { handler, readBody } from "@/server/http";
import { alertSchema, deleteAlert, updateAlert } from "@/server/services/alerts";

type P = { id: string };

export const PATCH = handler<P>("staff", async ({ req, db, params }) => updateAlert(db, params.id, await readBody(req, alertSchema.partial())));

export const DELETE = handler<P>("staff", async ({ db, params }) => {
  await deleteAlert(db, params.id);
  return { ok: true };
});
