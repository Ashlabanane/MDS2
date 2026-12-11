import { handler } from "@/server/http";
import { deleteReception, updateReception } from "@/server/services/receptions";

type P = { id: string };

export const PATCH = handler<P>("staff", async ({ req, db, actor, notify, params }) => updateReception(db, actor, params.id, await req.json(), notify));

export const DELETE = handler<P>("staff", async ({ db, params }) => {
  await deleteReception(db, params.id);
  return { ok: true };
});
