import { handler, readBody } from "@/server/http";
import { listOrders } from "@/server/services/orders";
import { placeProOrder, proClientId, proOrderSchema } from "@/server/services/pro";

export const GET = handler("pro", async ({ req, db, session }) =>
  listOrders(db, { clientId: proClientId(session!, req), includeArchived: true }),
);

export const POST = handler("pro", async ({ req, db, session, notify }) =>
  placeProOrder(db, notify, proClientId(session!, req), await readBody(req, proOrderSchema)),
);
