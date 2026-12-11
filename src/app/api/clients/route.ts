import { handler, jsonWithEtag, readBody } from "@/server/http";
import { clientSchema, clientsVersion, createClient, listClients } from "@/server/services/clients";

export const GET = handler("staff", async ({ req, db }) => jsonWithEtag(req, await clientsVersion(db), () => listClients(db)));

export const POST = handler(["Patron"], async ({ req, db }) => createClient(db, await readBody(req, clientSchema)));
