import { handler, jsonWithEtag, readBody } from "@/server/http";
import { autoArchiveOrders, createOrder, listOrders, orderCreateSchema, ordersDelta, ordersVersion } from "@/server/services/orders";
import { dbNow, parseSince } from "@/server/services/sync";

/** Sans paramètre : commandes non archivées (ETag + heure serveur) ; `?since=<ISO>` : seulement les changements. */
export const GET = handler("staff", async ({ req, db }) => {
  if (req.nextUrl.searchParams.get("archived") === "1") return listOrders(db, { includeArchived: true });
  await autoArchiveOrders(db); // au plus une fois par heure et par instance
  const since = parseSince(req.nextUrl.searchParams.get("since"));
  if (since) return ordersDelta(db, since);
  const [version, now] = await Promise.all([ordersVersion(db), dbNow(db)]);
  return jsonWithEtag(req, version, () => listOrders(db), { "X-Server-Time": now });
});

export const POST = handler("staff", async ({ req, db, actor, notify }) =>
  createOrder(db, actor, notify, await readBody(req, orderCreateSchema)),
);
