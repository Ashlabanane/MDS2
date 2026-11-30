import { z } from "zod";
import { handler, readBody, badRequest } from "@/server/http";
import { changeOwnPassword } from "@/server/services/users";

const schema = z.object({ current: z.string().min(1), next: z.string().min(6, "6 caractères minimum.") });

export const POST = handler("staff", async ({ req, db, session }) => {
  if (!session?.userId) throw badRequest("Compte introuvable.");
  const { current, next } = await readBody(req, schema);
  await changeOwnPassword(db, session.userId, current, next);
  return { ok: true };
});
