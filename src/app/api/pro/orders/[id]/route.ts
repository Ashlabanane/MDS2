import { handler, conflict, notFound } from "@/server/http";
import { deleteOrder, getOrder } from "@/server/services/orders";
import { proClientId } from "@/server/services/pro";

type P = { id: string };

export const GET = handler<P>("pro", async ({ req, db, session, params }) => {
  const order = await getOrder(db, params.id);
  if (order.clientId !== proClientId(session!, req)) throw notFound("Commande introuvable.");
  return order;
});

export const DELETE = handler<P>("pro", async ({ req, db, session, params }) => {
  const order = await getOrder(db, params.id);
  if (order.clientId !== proClientId(session!, req)) throw notFound("Commande introuvable.");
  if (order.status !== "Panier") throw conflict("Seul un panier enregistré peut être supprimé.");
  await deleteOrder(db, params.id);
  return { ok: true };
});
