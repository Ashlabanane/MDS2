import { sql } from "drizzle-orm";
import type { Executor } from "../db";
import { badRequest } from "../http";

/**
 * Synchronisation par différences : le client garde la liste et ne demande que ce qui a changé
 * depuis `since`. Marge de 5 s pour ne rien rater lors d'écritures concurrentes (les doublons
 * sont sans effet : ils remplacent la même ligne).
 */
export const SYNC_MARGIN_MS = 5_000;

export type SyncDelta<T> = {
  /** Vrai : le client doit recharger la liste complète (ex. catégories renommées). */
  full?: boolean;
  changed?: T[];
  /** Identifiants à retirer de la liste (ex. commandes archivées). */
  removed?: string[];
  /** Nombre attendu d'éléments après fusion : un écart (suppression) déclenche un rechargement complet. */
  count?: number;
  /** Heure de la base, à renvoyer comme `since` à la synchro suivante. */
  serverTime: string;
};

/** Heure de la base (et non de la fonction) : les horloges des instances peuvent dériver. */
export async function dbNow(db: Executor): Promise<string> {
  const result = await db.execute(sql`select now() as now`);
  return new Date((result as unknown as { rows: { now: string | Date }[] }).rows[0].now).toISOString();
}

/** `since` reçu du client, reculé de la marge de sécurité ; null si absent. */
export function parseSince(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  if (isNaN(date.getTime())) throw badRequest("Paramètre since invalide.");
  return new Date(date.getTime() - SYNC_MARGIN_MS);
}
