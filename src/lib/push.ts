import { api } from "./api";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Active les notifications push sur cet appareil. */
export async function enablePush(): Promise<void> {
  if (!pushSupported()) throw new Error("Ce navigateur ne gère pas les notifications push.");
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) throw new Error("Application non installée : disponible sur la version en ligne (HTTPS).");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Autorisation refusée dans le navigateur.");
  const { publicKey } = await api.get<{ publicKey: string }>("/api/push");
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }));
  await api.post("/api/push", subscription.toJSON());
}

export async function disablePush(): Promise<void> {
  const subscription = await currentPushSubscription();
  if (!subscription) return;
  await api.del("/api/push", { endpoint: subscription.endpoint }).catch(() => undefined);
  await subscription.unsubscribe();
}
