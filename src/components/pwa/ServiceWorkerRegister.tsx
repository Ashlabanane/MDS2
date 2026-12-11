"use client";

import { useEffect } from "react";

/** Enregistre le service worker (cache hors ligne + notifications push) en production. */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch((error) => console.warn("Service worker non enregistré :", error));
  }, []);
  return null;
}
