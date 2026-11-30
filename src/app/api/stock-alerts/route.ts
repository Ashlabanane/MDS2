import { handler, jsonWithEtag, readBody } from "@/server/http";
import { alertSchema, alertsVersion, createAlert, listAlerts } from "@/server/services/alerts";

export const GET = handler("staff", async ({ req, db }) => jsonWithEtag(req, await alertsVersion(db), () => listAlerts(db)));

export const POST = handler("staff", async ({ req, db, actor }) => createAlert(db, actor, await readBody(req, alertSchema)));
