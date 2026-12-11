import { handler, jsonWithEtag, readBody } from "@/server/http";
import { clientOrdersVersion, listOrders } from "@/server/services/orders";
import { placeProOrder, proClientId, proOrderSchema } from "@/server/services/pro";

// Interrogé toutes les 30 s par le portail : 304 sans relire la base tant que les commandes du client n'ont pas changé.
export const GET = handler("pro", async ({ req, db, session }) => {
  const clientId = proClientId(session!, req);
  return jsonWithEtag(req, await clientOrdersVersion(db, clientId), () => listOrders(db, { clientId, includeArchived: true }));
});

export const POST = handler("pro", async ({ req, db, session, notify }) =>
  placeProOrder(db, notify, proClientId(session!, req), await readBody(req, proOrderSchema)),
);
