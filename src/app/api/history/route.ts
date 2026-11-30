import { handler } from "@/server/http";
import { listActivity, listStockMovements } from "@/server/services/history";

export const GET = handler("staff", async ({ req, db }) => {
  const q = req.nextUrl.searchParams;
  const page = {
    limit: q.get("limit") ? Number(q.get("limit")) : undefined,
    before: q.get("before") ?? undefined,
    productId: q.get("productId") ?? undefined,
    referenceId: q.get("referenceId") ?? undefined,
  };
  return q.get("kind") === "activity" ? listActivity(db, page) : listStockMovements(db, page);
});
