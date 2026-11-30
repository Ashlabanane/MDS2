import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Client } from "@/lib/types";
import type { Executor } from "../db";
import { clients } from "../db/schema";
import { clean, notFound } from "../http";

const text = z.string().trim().optional().default("");
const optional = z
  .string()
  .nullish()
  .transform((v) => (v === undefined ? undefined : v?.trim() ? v.trim() : null));

export const clientSchema = z.object({
  name: z.string().trim().min(1, "Le nom du client est obligatoire."),
  address: text,
  postalCode: text,
  city: text,
  phone: text,
  email: optional,
  siret: optional,
  tvaIntra: optional,
  proAccessCode: optional,
  availableProductIds: z.array(z.string()).nullish(),
  customPrices: z.record(z.string(), z.number()).optional(),
});

/** Les codes d'accès sont stockés en majuscules, préfixés « MDS- ». */
export function normalizeProCode(code: string | null | undefined): string | null {
  if (!code) return null;
  const trimmed = code.trim().toUpperCase().replace(/^MDS-/, "");
  return trimmed ? `MDS-${trimmed}` : null;
}

type ClientRow = typeof clients.$inferSelect;

export function toClient({ createdAt: _c, updatedAt: _u, ...row }: ClientRow): Client {
  return clean(row) as unknown as Client;
}

export async function listClients(db: Executor): Promise<Client[]> {
  const rows = await db.select().from(clients).orderBy(asc(clients.name));
  return rows.map(toClient);
}

export async function clientsVersion(db: Executor) {
  const result = await db.execute(sql`select coalesce(extract(epoch from max(updated_at)),0) || ':' || count(*) as v from clients`);
  return String((result as unknown as { rows: { v: string }[] }).rows[0]?.v ?? "0");
}

export async function getClient(db: Executor, id: string): Promise<Client> {
  const [row] = await db.select().from(clients).where(eq(clients.id, id));
  if (!row) throw notFound("Client introuvable.");
  return toClient(row);
}

export async function findClientByProCode(db: Executor, code: string) {
  const normalized = normalizeProCode(code);
  if (!normalized) return undefined;
  const [row] = await db.select().from(clients).where(eq(clients.proAccessCode, normalized));
  return row ? toClient(row) : undefined;
}

export async function createClient(db: Executor, input: z.infer<typeof clientSchema>): Promise<Client> {
  const id = crypto.randomUUID();
  await db.insert(clients).values({
    ...input,
    id,
    proAccessCode: normalizeProCode(input.proAccessCode),
    customPrices: input.customPrices ?? {},
  });
  return getClient(db, id);
}

export async function updateClient(db: Executor, id: string, input: Partial<z.infer<typeof clientSchema>>): Promise<Client> {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) if (value !== undefined) patch[key] = value;
  if ("proAccessCode" in patch) patch.proAccessCode = normalizeProCode(patch.proAccessCode as string | null);
  const updated = await db.update(clients).set(patch).where(eq(clients.id, id)).returning({ id: clients.id });
  if (!updated.length) throw notFound("Client introuvable.");
  return getClient(db, id);
}

/** Fusionne des prix personnalisés (prix du pack pour les produits en pack). */
export async function mergeCustomPrices(db: Executor, id: string, prices: Record<string, number>) {
  const client = await getClient(db, id);
  await db
    .update(clients)
    .set({ customPrices: { ...(client.customPrices ?? {}), ...prices } })
    .where(eq(clients.id, id));
}

export async function deleteClient(db: Executor, id: string) {
  const deleted = await db.delete(clients).where(eq(clients.id, id)).returning({ id: clients.id });
  if (!deleted.length) throw notFound("Client introuvable.");
}
