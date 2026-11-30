import { toast } from "@/hooks/use-toast";

type ActionOptions = {
  /** Message de succès (aucun toast si absent). */
  success?: string;
  /** Titre du toast d'erreur. */
  error?: string;
};

/**
 * Exécute une action serveur et informe toujours l'utilisateur en cas d'échec.
 * Retourne `undefined` si l'action a échoué.
 */
export async function runAction<T>(fn: () => Promise<T>, options: ActionOptions = {}): Promise<T | undefined> {
  try {
    const result = await fn();
    const queued = (result as { queued?: boolean } | undefined)?.queued;
    if (queued) {
      toast({ title: "Hors ligne", description: "Action enregistrée : elle sera envoyée au retour du réseau." });
    } else if (options.success) {
      toast({ title: options.success });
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
