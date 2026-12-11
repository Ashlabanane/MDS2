import { handler, jsonWithEtag, readBody } from "@/server/http";
import { createProduct, listProducts, productCreateSchema, productsDelta, productsVersion } from "@/server/services/products";
import { dbNow, parseSince } from "@/server/services/sync";

/**
 * Sans paramètre : catalogue complet (ETag, + heure serveur pour la synchro suivante).
 * `?since=<ISO>` : seulement les produits modifiés depuis (quelques Ko au lieu d'environ 1 Mo).
 */
export const GET = handler("staff", async ({ req, db }) => {
  const since = parseSince(req.nextUrl.searchParams.get("since"));
  if (since) return productsDelta(db, since);
  const [version, now] = await Promise.all([productsVersion(db), dbNow(db)]);
  return jsonWithEtag(req, version, () => listProducts(db), { "X-Server-Time": now });
});

export const POST = handler("staff", async ({ req, db, actor, notify }) =>
  createProduct(db, actor, notify, await readBody(req, productCreateSchema)),
);
