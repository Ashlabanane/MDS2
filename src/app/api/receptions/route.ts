import { handler, jsonWithEtag, readBody } from "@/server/http";
import { createReception, listReceptions, receptionSaveSchema, receptionsVersion } from "@/server/services/receptions";

export const GET = handler("staff", async ({ req, db }) => {
  if (req.nextUrl.searchParams.get("all") === "1") return listReceptions(db, { all: true });
  return jsonWithEtag(req, await receptionsVersion(db), () => listReceptions(db));
});

export const POST = handler("staff", async ({ req, db, actor, notify }) => createReception(db, actor, await readBody(req, receptionSaveSchema), notify));
