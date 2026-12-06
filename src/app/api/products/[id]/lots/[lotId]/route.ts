import { handler, readBody } from "@/server/http";
import { deleteLot, lotUpdateSchema, updateLot } from "@/server/services/lots";
import { getProduct } from "@/server/services/products";

type P = { id: string; lotId: string };

export const PATCH = handler<P>(["Patron", "Dépôt", "Magasin"], async ({ req, db, actor, notify, params }) => {
  await updateLot(db, actor, notify, params.id, params.lotId, await readBody(req, lotUpdateSchema));
  return getProduct(db, params.id);
});

/** `?mode=remove` sort la quantité du stock ; par défaut le lot est fusionné avec le lot principal. */
export const DELETE = handler<P>(["Patron", "Dépôt", "Magasin"], async ({ req, db, actor, notify, params }) => {
  const mode = req.nextUrl.searchParams.get("mode") === "remove" ? "remove" : "merge";
  await deleteLot(db, actor, notify, params.id, params.lotId, mode);
  return getProduct(db, params.id);
});
