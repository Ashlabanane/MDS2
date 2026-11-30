import { handler, readBody } from "@/server/http";
import { deleteOrder, getOrder, orderUpdateSchema, updateOrder } from "@/server/services/orders";

type P = { id: string };

export const GET = handler<P>("staff", async ({ db, params }) => getOrder(db, params.id));

export const PATCH = handler<P>("staff", async ({ req, db, actor, notify, params }) =>
  updateOrder(db, actor, notify, params.id, await readBody(req, orderUpdateSchema)),
);

export const DELETE = handler<P>("staff", async ({ db, params }) => {
  await deleteOrder(db, params.id);
  return { ok: true };
});
