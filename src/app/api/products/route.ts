import { handler, jsonWithEtag, readBody } from "@/server/http";
import { createProduct, listProducts, productCreateSchema, productsVersion } from "@/server/services/products";

export const GET = handler("staff", async ({ req, db }) =>
  jsonWithEtag(req, await productsVersion(db), () => listProducts(db)),
);

export const POST = handler("staff", async ({ req, db, actor, notify }) =>
  createProduct(db, actor, notify, await readBody(req, productCreateSchema)),
);
