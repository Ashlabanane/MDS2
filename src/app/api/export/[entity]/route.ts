import { NextResponse } from "next/server";
import { handler, notFound } from "@/server/http";
import { exportCsv } from "@/server/services/exports";

export const GET = handler<{ entity: string }>(["Patron"], async ({ req, db, params }) => {
  const result = await exportCsv(db, params.entity, req.nextUrl.searchParams);
  if (!result) throw notFound("Export inconnu.");
  return new NextResponse(result.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.filename}"`,
    },
  });
});
