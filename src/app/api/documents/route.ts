import { handler, readBody } from "@/server/http";
import { createDraft, documentDraftSchema, documentTypeSchema, listDocumentSummaries } from "@/server/services/documents";

export const GET = handler(["Patron"], async ({ req, db }) => {
  const type = req.nextUrl.searchParams.get("type");
  return listDocumentSummaries(db, {
    type: type ? documentTypeSchema.parse(type) : undefined,
    clientId: req.nextUrl.searchParams.get("clientId") ?? undefined,
  });
});

export const POST = handler(["Patron"], async ({ req, db, actor }) => createDraft(db, actor, await readBody(req, documentDraftSchema)));
