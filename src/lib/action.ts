import { toast } from "@/hooks/use-toast";

type ActionOptions = {
  /** Titre du toast d'erreur. */
  error?: string;
  /** Ne pas afficher « Hors ligne » quand l'action est mise en attente (le bandeau de connexion suffit). */
  quietOffline?: boolean;
};

/**
 * Exécute une action serveur et informe toujours l'utilisateur en cas d'échec.
 * Retourne `undefined` si l'action a échoué.
 */
export async function runAction<T>(fn: () => Promise<T>, options: ActionOptions = {}): Promise<T | undefined> {
  try {
    const result = await fn();
    const queued = (result as { queued?: boolean } | undefined)?.queued;
    if (queued && !options.quietOffline) {
      toast({ title: "Hors ligne", description: "Action enregistrée : elle sera envoyée au retour du réseau." });
    }
    return result;
  } catch (error) {
    toast({
      variant: "destructive",
      title: options.error ?? "Action impossible",
      description: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}
