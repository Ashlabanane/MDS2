import { handler, notFound } from "@/server/http";
import { deleteCatalogItem, isCatalogEntity, updateCatalogItem } from "@/server/services/catalog";

type P = { entity: string; id: string };

export const PATCH = handler<P>(["Patron"], async ({ req, db, params }) => {
  if (!isCatalogEntity(params.entity)) throw notFound();
  return updateCatalogItem(db, params.entity, params.id, await req.json());
});

export const DELETE = handler<P>(["Patron"], async ({ db, params }) => {
  if (!isCatalogEntity(params.entity)) throw notFound();
  await deleteCatalogItem(db, params.entity, params.id);
  return { ok: true };
});
