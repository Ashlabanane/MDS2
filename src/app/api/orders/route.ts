import { handler, jsonWithEtag, readBody } from "@/server/http";
import { autoArchiveOrders, createOrder, listOrders, orderCreateSchema, ordersVersion } from "@/server/services/orders";

export const GET = handler("staff", async ({ req, db }) => {
  if (req.nextUrl.searchParams.get("archived") === "1") return listOrders(db, { includeArchived: true });
  await autoArchiveOrders(db);
  return jsonWithEtag(req, await ordersVersion(db), () => listOrders(db));
});

export const POST = handler("staff", async ({ req, db, actor, notify }) =>
  createOrder(db, actor, notify, await readBody(req, orderCreateSchema)),
);
