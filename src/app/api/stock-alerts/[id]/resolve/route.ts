import { handler, readBody } from "@/server/http";
import { resolveAlert, resolveSchema } from "@/server/services/alerts";

export const POST = handler<{ id: string }>("staff", async ({ req, db, actor, notify, params }) =>
  resolveAlert(db, actor, notify, params.id, await readBody(req, resolveSchema)),
);
