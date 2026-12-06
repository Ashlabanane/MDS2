import { handler, readBody } from "@/server/http";
import { addLot, lotCreateSchema, lotUpdateSchema, updateMainLot } from "@/server/services/lots";
import { getProduct } from "@/server/services/products";

type P = { id: string };

/** Nouveau lot (DLC et/ou emplacement différents). */
export const POST = handler<P>(["Patron", "Dépôt", "Magasin"], async ({ req, db, actor, notify, params }) => {
  await addLot(db, actor, notify, params.id, await readBody(req, lotCreateSchema));
  return getProduct(db, params.id);
});

/** Lot principal (stock hors lots supplémentaires). */
export const PATCH = handler<P>(["Patron", "Dépôt", "Magasin"], async ({ req, db, actor, notify, params }) => {
  await updateMainLot(db, actor, notify, params.id, await readBody(req, lotUpdateSchema));
  return getProduct(db, params.id);
});
