/**
 * File d'attente des actions faites hors ligne (préparation, réception).
 * Stockée dans le navigateur et rejouée dans l'ordre au retour du réseau.
 */
export type QueuedMutation = { id: string; method: string; url: string; body?: unknown; at: number };

const KEY = "mds-offline-queue";
export const QUEUE_EVENT = "mds-queue-change";

function read(): QueuedMutation[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as QueuedMutation[];
  } catch {
    return [];
  }
}

function write(items: QueuedMutation[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // stockage indisponible : on ne peut rien conserver
  }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(QUEUE_EVENT, { detail: items.length }));
}

export function pendingMutations(): number {
  return typeof window === "undefined" ? 0 : read().length;
}

export function enqueueMutation(m: Omit<QueuedMutation, "id" | "at">) {
  write([...read(), { ...m, id: crypto.randomUUID(), at: Date.now() }]);
}

let flushing = false;

/** Rejoue la file. Retourne le nombre d'actions envoyées et les éventuels échecs définitifs. */
export async function flushQueue(): Promise<{ sent: number; failed: { url: string; error: string }[] }> {
  if (flushing || typeof window === "undefined") return { sent: 0, failed: [] };
  flushing = true;
  const failed: { url: string; error: string }[] = [];
  let sent = 0;
  try {
    let items = read();
    while (items.length) {
      const [next] = items;
      let res: Response;
      try {
        res = await fetch(next.url, {
          method: next.method,
          headers: next.body !== undefined ? { "Content-Type": "application/json" } : undefined,
          body: next.body !== undefined ? JSON.stringify(next.body) : undefined,
          credentials: "same-origin",
        });
      } catch {
        break; // toujours hors ligne
      }
      if (!res.ok && res.status >= 500) break; // serveur indisponible : réessayer plus tard
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        failed.push({ url: next.url, error: data?.error ?? `Erreur ${res.status}` });
      } else {
        sent += 1;
      }
      items = read().filter((i) => i.id !== next.id);
      write(items);
    }
  } finally {
    flushing = false;
  }
  return { sent, failed };
}
