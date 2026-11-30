import { handler, readBody } from "@/server/http";
import { clientSchema, deleteClient, updateClient } from "@/server/services/clients";

type P = { id: string };

export const PATCH = handler<P>(["Patron"], async ({ req, db, params }) =>
  updateClient(db, params.id, await readBody(req, clientSchema.partial())),
);

export const DELETE = handler<P>(["Patron"], async ({ db, params }) => {
  await deleteClient(db, params.id);
  return { ok: true };
});
