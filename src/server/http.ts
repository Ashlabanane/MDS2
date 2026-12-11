import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodTypeAny, type output } from "zod";
import type { SessionInfo, StaffRole, UserRole } from "@/lib/types";
import { STAFF_ROLES } from "@/lib/types";
import { getDb, type Db } from "./db";
import { readSessionToken, SESSION_COOKIE } from "./auth/session";
import { NotificationBuffer } from "./services/notifications";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const notFound = (message = "Élément introuvable.") => new HttpError(404, message);
export const forbidden = (message = "Action non autorisée pour votre profil.") => new HttpError(403, message);
export const conflict = (message: string) => new HttpError(409, message);

/** Qui agit : utilisé pour l'historique et les journaux. */
export type Actor = {
  userId?: string;
  name: string;
  role: UserRole;
  clientId?: string;
};

export const SYSTEM_ACTOR: Actor = { name: "Système", role: "Patron" };

export type Access = "public" | "any" | "staff" | "patron" | "pro" | StaffRole[];

export type HandlerContext<P> = {
  req: NextRequest;
  params: P;
  session: SessionInfo | null;
  actor: Actor;
  db: Db;
  notify: NotificationBuffer;
};

function checkAccess(access: Access, session: SessionInfo | null) {
  if (access === "public") return;
  if (!session) throw new HttpError(401, "Session expirée. Veuillez vous reconnecter.");
  if (access === "any") return;
  if (access === "pro") {
    if (session.role === "Pro" || session.role === "Patron") return;
    throw forbidden();
  }
  if (session.role === "Pro") throw forbidden();
  if (access === "staff") return;
  if (access === "patron") {
    if (session.role !== "Patron") throw forbidden("Réservé au profil Patron.");
    return;
  }
  if (!access.includes(session.role as StaffRole)) throw forbidden();
}

function pgErrorMessage(error: unknown): HttpError | null {
  const code = (error as { code?: string })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
  if (code === "23505") return conflict("Cette valeur existe déjà (doublon).");
  if (code === "23503") return conflict("Élément lié à d'autres données.");
  return null;
}

export function handler<P = Record<string, string>>(access: Access, fn: (ctx: HandlerContext<P>) => Promise<unknown>) {
  return async (req: NextRequest, context: { params: Promise<P> }) => {
    try {
      const session = await readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
      checkAccess(access, session);
      const db = await getDb();
      const params = (context?.params ? await context.params : {}) as P;
      const notify = new NotificationBuffer();
      const actor: Actor = session
        ? { userId: session.userId, name: session.displayName, role: session.role, clientId: session.clientId }
        : SYSTEM_ACTOR;
      const result = await fn({ req, params, session, actor, db, notify });
      // Les notifications partent une fois l'écriture validée.
      notify.flush(db).catch((error) => console.error("[notifications]", error));
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (error) {
      const known = error instanceof HttpError ? error : pgErrorMessage(error);
      if (known) return NextResponse.json({ error: known.message }, { status: known.status });
      if (error instanceof ZodError) {
        const first = error.issues[0];
        return NextResponse.json(
          { error: `Donnée invalide${first?.path.length ? ` (${first.path.join(".")})` : ""} : ${first?.message ?? ""}` },
          { status: 400 },
        );
      }
      console.error(`[api] ${req.method} ${req.nextUrl.pathname}`, error);
      return NextResponse.json({ error: "Erreur serveur inattendue. Réessayez ou contactez l'administrateur." }, { status: 500 });
    }
  };
}

export async function readBody<S extends ZodTypeAny>(req: NextRequest, schema: S): Promise<output<S>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw badRequest("Corps de requête JSON invalide.");
  }
  return schema.parse(json);
}

/**
 * Réponse JSON avec ETag : le navigateur revalide (If-None-Match) et reçoit
 * un 304 sans corps tant que la donnée n'a pas changé.
 */
export async function jsonWithEtag(req: NextRequest, version: string, produce: () => Promise<unknown>, extraHeaders: Record<string, string> = {}) {
  const etag = `W/"${version}"`;
  const headers = { ETag: etag, "Cache-Control": "private, no-cache", ...extraHeaders };
  if (req.headers.get("if-none-match") === etag) return new NextResponse(null, { status: 304, headers });
  return NextResponse.json(await produce(), { headers });
}

export function isStaffRole(role: UserRole): role is StaffRole {
  return (STAFF_ROLES as string[]).includes(role);
}

/** Supprime les clés nulles pour coller aux types optionnels du client. */
export function clean<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) if (value !== null && value !== undefined) out[key] = value;
  return out as T;
}
