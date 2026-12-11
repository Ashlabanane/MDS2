"use client";

import { useEffect } from "react";

const EDITABLE = "input, textarea, select, [contenteditable='true']";

/**
 * iPhone / iPad : Safari ignore `user-scalable=no`, et un `maximum-scale=1` permanent laisse parfois la
 * page zoomée ou décalée après la fermeture du clavier (il fallait zoomer puis dézoomer à la main).
 * Ici :
 * - le pincement est bloqué (événements `gesture*`, propres à Safari) ;
 * - si la page reste zoomée quand on quitte un champ, l'échelle est remise à 1 en verrouillant
 *   brièvement le viewport, puis le viewport normal est rétabli ;
 * - la position est recalée pour que les éléments fixes (barres, fenêtres) retrouvent leur place.
 * Le zoom au toucher d'un champ est évité par la taille de police de 16 px (globals.css) ;
 * le double tap par `touch-action: manipulation`.
 */
export default function IosZoomGuard() {
  useEffect(() => {
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!ios) return;

    const block = (event: Event) => event.preventDefault();
    document.addEventListener("gesturestart", block, { passive: false });
    document.addEventListener("gesturechange", block, { passive: false });

    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const original = meta?.content ?? "width=device-width, initial-scale=1";
    let restore: number | undefined;

    const resetZoom = () => {
      const viewport = window.visualViewport;
      if (meta && viewport && viewport.scale > 1.01) {
        meta.content = `${original}, maximum-scale=1`;
        window.clearTimeout(restore);
        restore = window.setTimeout(() => {
          meta.content = original;
        }, 400);
      }
      // Clavier refermé : iOS laisse parfois la page décalée, un recalage suffit.
      window.scrollTo(window.scrollX, window.scrollY);
    };

    const onFocusOut = () => {
      // On attend la cible suivante : passer d'un champ à l'autre garde le clavier ouvert.
      window.setTimeout(() => {
        if (!document.activeElement?.matches(EDITABLE)) resetZoom();
      }, 120);
    };
    document.addEventListener("focusout", onFocusOut);
    window.addEventListener("orientationchange", resetZoom);

    return () => {
      document.removeEventListener("gesturestart", block);
      document.removeEventListener("gesturechange", block);
      document.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("orientationchange", resetZoom);
      window.clearTimeout(restore);
    };
  }, []);

  return null;
}
