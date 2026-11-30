import { handler, jsonWithEtag } from "@/server/http";
import { catalogVersion } from "@/server/services/catalog";
import { clientsVersion } from "@/server/services/clients";
import { productsVersion } from "@/server/services/products";
import { proCatalog, proClientId } from "@/server/services/pro";

// Revalidé toutes les 2 minutes par le portail : 304 sans corps tant que produits, catégories et clients n'ont pas changé.
export const GET = handler("pro", async ({ req, db, session }) => {
  const clientId = proClientId(session!, req);
  const [products, catalog, clients] = await Promise.all([productsVersion(db), catalogVersion(db), clientsVersion(db)]);
  return jsonWithEtag(req, `pro-${clientId}-${products}-${catalog}-${clients}`, () => proCatalog(db, clientId));
});
