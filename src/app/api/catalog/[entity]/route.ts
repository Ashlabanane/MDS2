import { handler, notFound } from "@/server/http";
import { createCatalogItem, isCatalogEntity } from "@/server/services/catalog";

export const POST = handler<{ entity: string }>(["Patron"], async ({ req, db, params }) => {
  if (!isCatalogEntity(params.entity)) throw notFound();
  return createCatalogItem(db, params.entity, await req.json());
});
