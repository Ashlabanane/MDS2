import { enqueueMutation } from "./offline-queue";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export const NETWORK_ERROR_MESSAGE = "Connexion au serveur impossible. Vérifiez votre réseau.";

type Options = {
  /** Met l'action en file d'attente si le réseau est coupé (rejouée au retour de la connexion). */
  queueIfOffline?: boolean;
};

async function request<T>(method: string, url: string, body?: unknown, options: Options = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
  } catch {
    if (options.queueIfOffline && method !== "GET") {
      enqueueMutation({ method, url, body });
      return { queued: true } as T;
    }
    throw new ApiError(NETWORK_ERROR_MESSAGE, 0);
  }

  if (res.status === 401 && !url.startsWith("/api/auth") && typeof window !== "undefined") {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.href = `/login?next=${next}`;
    throw new ApiError("Session expirée. Veuillez vous reconnecter.", 401);
  }

  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError((data as { error?: string } | null)?.error ?? `Erreur ${res.status}`, res.status);
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>("GET", url),
  post: <T>(url: string, body?: unknown, options?: Options) => request<T>("POST", url, body ?? {}, options),
  patch: <T>(url: string, body: unknown, options?: Options) => request<T>("PATCH", url, body, options),
  put: <T>(url: string, body: unknown) => request<T>("PUT", url, body),
  del: <T>(url: string, body?: unknown) => request<T>("DELETE", url, body),
};

export const fetcher = <T>(url: string) => api.get<T>(url);
