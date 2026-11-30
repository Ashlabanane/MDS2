import { handler, readBody } from "@/server/http";
import { deleteProduct, getProduct, productUpdateSchema, updateProduct } from "@/server/services/products";

type P = { id: string };

export const GET = handler<P>("staff", async ({ db, params }) => getProduct(db, params.id));

export const PATCH = handler<P>("staff", async ({ req, db, actor, notify, params }) =>
  updateProduct(db, actor, notify, params.id, await readBody(req, productUpdateSchema)),
);

export const DELETE = handler<P>(["Patron"], async ({ db, actor, params }) => {
  await deleteProduct(db, actor, params.id);
  return { ok: true };
});
