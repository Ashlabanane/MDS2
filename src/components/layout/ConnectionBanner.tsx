"use client";

import { useEffect, useState } from "react";
import { CloudOff, RefreshCw, WifiOff } from "lucide-react";
import { useOptionalData } from "@/contexts/DataContext";
import { flushQueue, pendingMutations, QUEUE_EVENT } from "@/lib/offline-queue";
import { toast } from "@/hooks/use-toast";

/**
 * Bandeau d'état : hors ligne, serveur injoignable, actions en attente
 * d'envoi. Rejoue automatiquement la file au retour du réseau.
 */
export default function ConnectionBanner() {
  const data = useOptionalData();
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    setOnline(navigator.onLine);
    setPending(pendingMutations());

    const sync = async () => {
      const { sent, failed } = await flushQueue();
      if (sent) {
        toast({ title: "Synchronisé", description: `${sent} action(s) faite(s) hors ligne ont été envoyées.` });
        data?.refresh.all();
      }
      for (const f of failed) toast({ variant: "destructive", title: "Action hors ligne refusée", description: f.error });
    };
    const onOnline = () => {
      setOnline(true);
      void sync();
    };
    const onOffline = () => setOnline(false);
    const onQueue = (e: Event) => setPending((e as CustomEvent<number>).detail);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(QUEUE_EVENT, onQueue);
    if (navigator.onLine) void sync();
    const timer = window.setInterval(() => navigator.onLine && pendingMutations() > 0 && void sync(), 30_000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(QUEUE_EVENT, onQueue);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!online) {
    return (
      <div role="status" className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-amber-500 px-4 py-2 text-sm font-medium text-black">
        <WifiOff className="h-4 w-4" aria-hidden />
        Hors ligne : les données affichées peuvent dater.
        {pending > 0 && ` ${pending} action(s) en attente d'envoi.`}
      </div>
    );
  }
  if (pending > 0) {
    return (
      <div role="status" className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-sky-600 px-4 py-2 text-sm font-medium text-white">
        <RefreshCw className="h-4 w-4 animate-spin" aria-hidden />
        Envoi de {pending} action(s) faite(s) hors ligne…
      </div>
    );
  }
  if (data?.syncError) {
    return (
      <div role="alert" className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground">
        <CloudOff className="h-4 w-4" aria-hidden />
        Serveur injoignable : {data.syncError.message} Nouvelle tentative automatique…
      </div>
    );
  }
  return null;
}
