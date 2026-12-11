import { ApiError, fetcher, NETWORK_ERROR_MESSAGE } from "./api";

/** Réponse d'une synchro par différences (`?since=…`), voir src/server/services/sync.ts. */
export type Delta<T> = {
  full?: boolean;
  changed?: T[];
  removed?: string[];
  count?: number;
  serverTime: string;
};

/**
 * Fusionne les changements dans la liste : ajoute ou remplace par `id`, retire `removed`, trie.
 * Renvoie null quand il faut recharger la liste complète (demandé par le serveur, ou nombre
 * d'éléments différent du serveur : un élément a été supprimé).
 */
export function mergeDelta<T extends { id: string }>(items: T[], delta: Delta<T>, compare: (a: T, b: T) => number): T[] | null {
  if (delta.full) return null;
  const byId = new Map(items.map((item) => [item.id, item]));
  for (const item of delta.changed ?? []) byId.set(item.id, item);
  for (const id of delta.removed ?? []) byId.delete(id);
  const merged = [...byId.values()].sort(compare);
  if (delta.count !== undefined && merged.length !== delta.count) return null;
  return merged;
}

/**
 * Fetcher SWR « par différences » : premier appel = liste complète (avec son heure serveur),
 * appels suivants = `?since=` + fusion. La liste reste en mémoire dans la fermeture.
 * Toute anomalie (erreur, écart de nombre, `full`) repasse par un chargement complet.
 */
export function createDeltaFetcher<T extends { id: string }>(compare: (a: T, b: T) => number) {
  let state: { items: T[]; serverTime: string } | null = null;

  const loadFull = async (url: string): Promise<T[]> => {
    let res: Response;
    try {
      res = await fetch(url, { credentials: "same-origin" });
    } catch {
      throw new ApiError(NETWORK_ERROR_MESSAGE, 0);
    }
    // Erreurs (session expirée, serveur…) : traitées comme ailleurs par le fetcher habituel.
    if (!res.ok) return fetcher<T[]>(url);
    const items = ((await res.json()) as T[]).sort(compare);
    const serverTime = res.headers.get("X-Server-Time");
    state = serverTime ? { items, serverTime } : null;
    return items;
  };

  return async (url: string): Promise<T[]> => {
    const current = state;
    if (current) {
      try {
        const delta = await fetcher<Delta<T>>(`${url}?since=${encodeURIComponent(current.serverTime)}`);
        const merged = mergeDelta(current.items, delta, compare);
        if (merged) {
          // Rien n'a changé : on garde le même tableau (pas de nouveau rendu).
          const unchanged = !delta.changed?.length && !delta.removed?.length;
          state = { items: unchanged ? current.items : merged, serverTime: delta.serverTime };
          return state.items;
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 0) throw error; // hors ligne : on garde la liste affichée
      }
    }
    return loadFull(url);
  };
}
