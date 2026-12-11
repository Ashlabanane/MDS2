import { handler, jsonWithEtag } from "@/server/http";
import { catalogVersion, listCatalog } from "@/server/services/catalog";

export const GET = handler("any", async ({ req, db }) => jsonWithEtag(req, await catalogVersion(db), () => listCatalog(db)));
