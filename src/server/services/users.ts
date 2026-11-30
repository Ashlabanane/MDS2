import { and, asc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { STAFF_ROLES, type AppUser } from "@/lib/types";
import type { Executor } from "../db";
import { users } from "../db/schema";
import { hashPassword, verifyPassword } from "../auth/password";
import { badRequest, clean, conflict, notFound, type Actor } from "../http";
import { logActivity } from "./activity";

const roleSchema = z.enum(STAFF_ROLES as [string, ...string[]]);

export const userCreateSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, "Identifiant trop court.")
    .regex(/^[a-zA-Z0-9._-]+$/, "Identifiant : lettres, chiffres, point, tiret uniquement."),
  displayName: z.string().trim().min(1, "Le nom affiché est obligatoire."),
  email: z.string().trim().email("E-mail invalide.").or(z.literal("")).nullish(),
  role: roleSchema,
  password: z.string().min(6, "Mot de passe : 6 caractères minimum."),
  active: z.boolean().optional(),
});

export const userUpdateSchema = userCreateSchema.partial().extend({
  password: z.string().min(6, "Mot de passe : 6 caractères minimum.").optional().or(z.literal("")),
});

type UserRow = typeof users.$inferSelect;
const toUser = ({ passwordHash: _p, createdAt: _c, updatedAt: _u, ...row }: UserRow) => clean(row) as unknown as AppUser;

export async function listUsers(db: Executor) {
  return (await db.select().from(users).orderBy(asc(users.displayName))).map(toUser);
}

export async function authenticate(db: Executor, username: string, password: string) {
  const [row] = await db.select().from(users).where(eq(sql`lower(${users.username})`, username.trim().toLowerCase()));
  if (!row || !row.active) return null;
  if (!(await verifyPassword(password, row.passwordHash))) return null;
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, row.id));
  return toUser(row);
}

export async function createUser(db: Executor, actor: Actor, input: z.infer<typeof userCreateSchema>) {
  const { password, ...rest } = input;
  const [row] = await db
    .insert(users)
    .values({ ...rest, username: rest.username.toLowerCase(), email: rest.email || null, passwordHash: await hashPassword(password) })
    .returning();
  await logActivity(db, actor, { type: "user", entityType: "user", entityId: row.id, details: `Compte « ${row.displayName} » (${row.role}) créé.` });
  return toUser(row);
}

async function ensureAnotherPatron(db: Executor, excludingId: string) {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(and(eq(users.role, "Patron"), eq(users.active, true), ne(users.id, excludingId)));
  if (count === 0) throw conflict("Il doit rester au moins un compte Patron actif.");
}

export async function updateUser(db: Executor, actor: Actor, id: string, input: z.infer<typeof userUpdateSchema>) {
  const [existing] = await db.select().from(users).where(eq(users.id, id));
  if (!existing) throw notFound("Utilisateur introuvable.");
  const { password, ...rest } = input;
  const patch: Partial<typeof users.$inferInsert> = {};
  for (const [key, value] of Object.entries(rest)) if (value !== undefined) (patch as Record<string, unknown>)[key] = value;
  if (patch.username) patch.username = patch.username.toLowerCase();
  if ("email" in patch) patch.email = patch.email || null;
  if (password) patch.passwordHash = await hashPassword(password);
  const losesPatron = existing.role === "Patron" && ((patch.role && patch.role !== "Patron") || patch.active === false);
  if (losesPatron) await ensureAnotherPatron(db, id);
  if (id === actor.userId && patch.active === false) throw badRequest("Vous ne pouvez pas désactiver votre propre compte.");
  const [row] = await db.update(users).set(patch).where(eq(users.id, id)).returning();
  await logActivity(db, actor, { type: "user", entityType: "user", entityId: id, details: `Compte « ${row.displayName} » modifié.` });
  return toUser(row);
}

export async function deleteUser(db: Executor, actor: Actor, id: string) {
  if (id === actor.userId) throw badRequest("Vous ne pouvez pas supprimer votre propre compte.");
  const [existing] = await db.select().from(users).where(eq(users.id, id));
  if (!existing) throw notFound("Utilisateur introuvable.");
  if (existing.role === "Patron") await ensureAnotherPatron(db, id);
  await db.delete(users).where(eq(users.id, id));
  await logActivity(db, actor, { type: "user", entityType: "user", entityId: id, details: `Compte « ${existing.displayName} » supprimé.` });
}

export async function changeOwnPassword(db: Executor, userId: string, current: string, next: string) {
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  if (!row || !(await verifyPassword(current, row.passwordHash))) throw badRequest("Mot de passe actuel incorrect.");
  if (next.length < 6) throw badRequest("Mot de passe : 6 caractères minimum.");
  await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, userId));
}
