/** Bip court (succès aigu, erreur grave) + vibration : indispensable avec une douchette en entrepôt. */
export function scanSignal(ok: boolean) {
  try {
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    osc.frequency.value = ok ? 880 : 220;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.08 : 0.25));
    osc.onended = () => void ctx.close();
  } catch {
    // audio indisponible
  }
  navigator.vibrate?.(ok ? 40 : [80, 60, 80]);
}

/**
 * La caméra décode le même code plusieurs fois par seconde : on ignore une
 * relecture identique pendant `delayMs`.
 */
export function createScanFilter(delayMs = 1500) {
  let last = "";
  let at = 0;
  return (code: string) => {
    const now = Date.now();
    if (code === last && now - at < delayMs) return false;
    last = code;
    at = now;
    return true;
  };
}

/** Écran tactile sans clavier physique : on évite d'ouvrir le clavier virtuel à chaque focus. */
export function isTouchDevice() {
  return typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
}
