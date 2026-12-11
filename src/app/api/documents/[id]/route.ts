import { handler } from "@/server/http";
import { deleteDraft, getDocument, updateDraft } from "@/server/services/documents";

type P = { id: string };

export const GET = handler<P>(["Patron"], async ({ db, params }) => getDocument(db, params.id));

export const PATCH = handler<P>(["Patron"], async ({ req, db, params }) => updateDraft(db, params.id, await req.json()));

export const DELETE = handler<P>(["Patron"], async ({ db, params }) => {
  await deleteDraft(db, params.id);
  return { ok: true };
});
