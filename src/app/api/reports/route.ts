import { handler } from "@/server/http";
import { buildReport } from "@/server/services/reports";

export const GET = handler(["Patron"], async ({ req, db }) => {
  const { from, to } = reportPeriod(req.nextUrl.searchParams);
  return buildReport(db, from, to);
});

function reportPeriod(q: URLSearchParams) {
  const to = q.get("to") ? new Date(q.get("to")!) : new Date();
  const from = q.get("from") ? new Date(q.get("from")!) : new Date(to.getFullYear(), to.getMonth(), 1);
  return { from, to };
}
