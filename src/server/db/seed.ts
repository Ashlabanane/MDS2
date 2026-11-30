import { sql } from "drizzle-orm";
import { DEFAULT_SETTINGS } from "@/lib/defaults";
import { hashPassword } from "../auth/password";
import type { Db } from "./index";
import { settings, users } from "./schema";

/**
 * Comptes créés au premier démarrage : ce sont les identifiants historiques,
 * pour que l'équipe puisse se connecter immédiatement. Ils se modifient dans
 * Paramètres > Utilisateurs.
 */
const INITIAL_USERS = [
  { username: "arul", displayName: "Arul", role: "Patron", password: "AdminMonde" },
  { username: "magasin", displayName: "Magasin", role: "Magasin", password: "Saveurdumonde" },
  { username: "depot", displayName: "Dépôt", role: "Dépôt", password: "DepotSaveur" },
  { username: "caucri", displayName: "Caucri", role: "Caucri", password: "CaucriMonde" },
] as const;

export async function seedIfEmpty(db: Db) {
  await db.insert(settings).values({ id: "app", data: DEFAULT_SETTINGS }).onConflictDoNothing();

  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(users);
  if (count === 0) {
    for (const u of INITIAL_USERS) {
      await db
        .insert(users)
        .values({
          username: u.username,
          displayName: u.displayName,
          role: u.role,
          passwordHash: await hashPassword(u.password),
        })
        .onConflictDoNothing();
    }
  }
}
