import { handler, readBody } from "@/server/http";
import { deleteUser, updateUser, userUpdateSchema } from "@/server/services/users";

type P = { id: string };

export const PATCH = handler<P>(["Patron"], async ({ req, db, actor, params }) =>
  updateUser(db, actor, params.id, await readBody(req, userUpdateSchema)),
);

export const DELETE = handler<P>(["Patron"], async ({ db, actor, params }) => {
  await deleteUser(db, actor, params.id);
  return { ok: true };
});
