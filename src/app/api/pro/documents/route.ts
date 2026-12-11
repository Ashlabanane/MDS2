import { handler } from "@/server/http";
import { listDocuments } from "@/server/services/documents";
import { proClientId } from "@/server/services/pro";

export const GET = handler("pro", async ({ req, db, session }) =>
  listDocuments(db, { clientId: proClientId(session!, req), finalizedOnly: true }),
);
