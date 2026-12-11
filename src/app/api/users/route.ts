import { handler, readBody } from "@/server/http";
import { createUser, listUsers, userCreateSchema } from "@/server/services/users";

export const GET = handler(["Patron"], async ({ db }) => listUsers(db));

export const POST = handler(["Patron"], async ({ req, db, actor }) => createUser(db, actor, await readBody(req, userCreateSchema)));
