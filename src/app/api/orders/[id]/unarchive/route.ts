import { handler } from "@/server/http";
import { getOrder, unarchiveOrder } from "@/server/services/orders";

export const POST = handler<{ id: string }>(["Patron"], async ({ db, params }) => {
  await unarchiveOrder(db, params.id);
  return getOrder(db, params.id);
});
