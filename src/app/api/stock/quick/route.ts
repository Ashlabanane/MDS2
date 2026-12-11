import { handler, readBody } from "@/server/http";
import { quickMoveSchema, quickStockMove } from "@/server/services/lots";

/** Entrée ou sortie de stock rapide (onglet Réception). */
export const POST = handler(["Patron", "Dépôt", "Caucri", "Magasin"], async ({ req, db, actor, notify }) =>
  quickStockMove(db, actor, notify, await readBody(req, quickMoveSchema)),
);
