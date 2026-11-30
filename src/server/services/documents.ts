import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { clientUnitPrice, computeTotals, lineTotalTTC } from "@/lib/pricing";
import type { BillingDocument, Client, DocumentItem, DocumentType, Product, Tva } from "@/lib/types";
import type { Db, Executor } from "../db";
import { clients, documentSequences, documents, orders, products } from "../db/schema";
import { badRequest, clean, conflict, notFound, type Actor } from "../http";
import { logActivity } from "./activity";
import { getSettings } from "./settings";
import { tvaSchema } from "./products";

export const DOCUMENT_TYPES = ["Devis", "Facture", "Bon de livraison", "Avoir"] as const;
export const documentTypeSchema = z.enum(DOCUMENT_TYPES);

export const documentItemSchema = z.object({
  productId: z.string().min(1),
  productName: z.string().trim().min(1),
  originalQuantity: z.number().finite(),
  sellingPrice: z.number().finite(),
  tva: tvaSchema,
  actualWeight: z.number().finite().optional(),
  orderAsUnits: z.boolean().optional(),
});

export const documentDraftSchema = z.object({
  type: documentTypeSchema,
  reference: z.string().trim().optional().default(""),
  clientId: z.string().nullish(),
  items: z.array(documentItemSchema).default([]),
  notes: z.string().nullish(),
  date: z.string().datetime({ offset: true }).optional(),
  sourceDocumentId: z.string().nullish(),
  sourceOrderIds: z.array(z.string()).optional(),
  creditedDocumentId: z.string().nullish(),
});

type DocRow = typeof documents.$inferSelect;

export function toDocument(row: DocRow, clientName?: string): BillingDocument {
  const { createdByUserId: _c, sequence: _s, ...rest } = row;
  return clean({
    ...rest,
    clientName: row.clientSnapshot?.name ?? clientName ?? "",
  } as unknown as Record<string, unknown>) as unknown as BillingDocument;
}

async function clientNames(db: Executor) {
  const rows = await db.select({ id: clients.id, name: clients.name }).from(clients);
  return new Map(rows.map((c) => [c.id, c.name]));
}

/** Fige les informations produit utiles au calcul (pack, prix au kilo) dans chaque ligne. */
async function freezeItems(db: Executor, items: z.infer<typeof documentItemSchema>[]): Promise<DocumentItem[]> {
  const ids = [...new Set(items.map((i) => i.productId))];
  const rows = ids.length
    ? await db
        .select({ id: products.id, isPack: products.isPack, packQuantity: products.packQuantity, isPricePerKg: products.isPricePerKg })
        .from(products)
        .where(inArray(products.id, ids))
    : [];
  const byId = new Map(rows.map((p) => [p.id, p]));
  return items.map((item) => {
    const p = byId.get(item.productId);
    return clean({
      ...item,
      packQuantity: p?.isPack && p.packQuantity && p.packQuantity > 1 ? p.packQuantity : undefined,
      isPricePerKg: p?.isPricePerKg || undefined,
    }) as DocumentItem;
  });
}

export function documentTotals(items: DocumentItem[]) {
  return computeTotals(items.map((item) => ({ totalTTC: lineTotalTTC(item), tva: item.tva })));
}

/** Liste allégée pour l'écran Facturation : sans les lignes (≈ 90 % du poids), récupérées à l'ouverture du document. */
export async function listDocumentSummaries(db: Executor, filters: { type?: DocumentType; clientId?: string } = {}): Promise<BillingDocument[]> {
  const docs = await listDocuments(db, filters);
  return docs.map(({ items, clientSnapshot: _s, ...rest }) => ({ ...rest, items: [], itemCount: items.length }));
}

export async function listDocuments(db: Executor, filters: { type?: DocumentType; clientId?: string; finalizedOnly?: boolean } = {}) {
  const conditions = [];
  if (filters.type) conditions.push(eq(documents.type, filters.type));
  if (filters.clientId) conditions.push(eq(documents.clientId, filters.clientId));
  if (filters.finalizedOnly) conditions.push(eq(documents.status, "Finalisé"));
  const [rows, names] = await Promise.all([
    db.select().from(documents).where(conditions.length ? and(...conditions) : undefined).orderBy(desc(documents.date)),
    clientNames(db),
  ]);
  return rows.map((r) => toDocument(r, r.clientId ? names.get(r.clientId) : undefined));
}

async function getRow(db: Executor, id: string, lock = false) {
  const query = db.select().from(documents).where(eq(documents.id, id));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw notFound("Document introuvable.");
  return row;
}

export async function getDocument(db: Executor, id: string) {
  const row = await getRow(db, id);
  const names = row.clientId && !row.clientSnapshot ? await clientNames(db) : undefined;
  return toDocument(row, row.clientId ? names?.get(row.clientId) : undefined);
}

export async function createDraft(db: Executor, actor: Actor, input: z.input<typeof documentDraftSchema>) {
  const data = documentDraftSchema.parse(input);
  const items = await freezeItems(db, data.items);
  const [row] = await db
    .insert(documents)
    .values({
      type: data.type,
      status: "Brouillon",
      reference: data.reference,
      clientId: data.clientId || null,
      items,
      totals: documentTotals(items),
      notes: data.notes || null,
      date: data.date ? new Date(data.date) : new Date(),
      sourceDocumentId: data.sourceDocumentId || null,
      sourceOrderIds: data.sourceOrderIds ?? [],
      creditedDocumentId: data.creditedDocumentId || null,
      createdByUserId: actor.userId,
    })
    .returning();
  return getDocument(db, row.id);
}

function assertEditable(row: DocRow) {
  if (row.status === "Finalisé") {
    throw conflict(
      row.type === "Facture"
        ? "Facture finalisée : elle ne peut plus être modifiée. Créez un avoir pour la corriger."
        : "Document finalisé : il ne peut plus être modifié. Dupliquez-le pour en créer une nouvelle version.",
    );
  }
}

export async function updateDraft(db: Executor, id: string, input: Partial<z.input<typeof documentDraftSchema>>) {
  const data = documentDraftSchema.partial().parse(input);
  const row = await getRow(db, id);
  assertEditable(row);
  const patch: Partial<typeof documents.$inferInsert> = {};
  if (data.reference !== undefined) patch.reference = data.reference;
  if (data.clientId !== undefined) patch.clientId = data.clientId || null;
  if (data.notes !== undefined) patch.notes = data.notes || null;
  if (data.date) patch.date = new Date(data.date);
  if (data.items) {
    patch.items = await freezeItems(db, data.items);
    patch.totals = documentTotals(patch.items);
  }
  if (Object.keys(patch).length) await db.update(documents).set(patch).where(eq(documents.id, id));
  return getDocument(db, id);
}

export async function deleteDraft(db: Executor, id: string) {
  const row = await getRow(db, id);
  if (row.status === "Finalisé") throw conflict("Un document finalisé ne peut pas être supprimé (obligation de conservation).");
  await db.delete(documents).where(eq(documents.id, id));
}

/** Prochain numéro de la séquence (atomique, sans trou entre deux documents finalisés). */
async function nextSequence(db: Executor, key: string): Promise<number> {
  const [row] = await db
    .insert(documentSequences)
    .values({ key, lastValue: 1 })
    .onConflictDoUpdate({ target: documentSequences.key, set: { lastValue: sql`${documentSequences.lastValue} + 1` } })
    .returning({ value: documentSequences.lastValue });
  return row.value;
}

export function formatDocumentNumber(prefix: string, year: number, sequence: number) {
  return `${prefix}-${year}-${String(sequence).padStart(5, "0")}`;
}

/**
 * Finalise : contrôle, fige le client, attribue le numéro séquentiel et, au
 * besoin, mémorise les prix appliqués comme prix personnalisés du client.
 */
export async function finalizeDocument(db: Db, actor: Actor, id: string, options: { saveCustomPrices?: boolean } = {}) {
  return db.transaction(async (tx) => {
    const row = await getRow(tx, id, true);
    assertEditable(row);
    if (!row.clientId) throw badRequest("Choisissez un client avant de finaliser.");
    if (!row.items.length) throw badRequest("Le document ne contient aucune ligne.");
    if (row.type !== "Bon de livraison" && row.items.some((i) => !i.sellingPrice && i.sellingPrice !== 0)) {
      throw badRequest("Certaines lignes n'ont pas de prix.");
    }
    if (row.type === "Avoir" && !row.creditedDocumentId) throw badRequest("Un avoir doit référencer une facture.");

    const [client] = await tx.select().from(clients).where(eq(clients.id, row.clientId));
    if (!client) throw badRequest("Client introuvable.");
    const appSettings = await getSettings(tx);
    const issueDate = new Date();
    const year = issueDate.getFullYear();
    const sequence = await nextSequence(tx, `${row.type}-${year}`);
    const number = formatDocumentNumber(appSettings.invoice.prefixes[row.type as DocumentType] ?? "DOC", year, sequence);
    const dueDate =
      row.type === "Facture" ? new Date(issueDate.getTime() + appSettings.invoice.paymentTermsDays * 24 * 60 * 60 * 1000) : null;

    const items = await freezeItems(tx, row.items);
    const [updated] = await tx
      .update(documents)
      .set({
        status: "Finalisé",
        number,
        sequence,
        date: issueDate,
        dueDate,
        finalizedAt: issueDate,
        items,
        totals: documentTotals(items),
        clientSnapshot: clean({
          name: client.name,
          address: client.address,
          postalCode: client.postalCode,
          city: client.city,
          phone: client.phone,
          email: client.email,
          siret: client.siret,
          tvaIntra: client.tvaIntra,
        }) as BillingDocument["clientSnapshot"],
      })
      .where(eq(documents.id, id))
      .returning();

    if (options.saveCustomPrices && (row.type === "Devis" || row.type === "Facture")) {
      const prices: Record<string, number> = {};
      for (const item of items) {
        prices[item.productId] = item.packQuantity && !item.isPricePerKg ? item.sellingPrice * item.packQuantity : item.sellingPrice;
      }
      await tx
        .update(clients)
        .set({ customPrices: { ...(client.customPrices ?? {}), ...prices } })
        .where(eq(clients.id, client.id));
    }

    await logActivity(tx, actor, {
      type: "document",
      entityType: "document",
      entityId: id,
      details: `${row.type} ${number} finalisé(e) pour ${client.name} (${updated.totals.totalTTC.toFixed(2)} € TTC).`,
    });
    return toDocument(updated);
  });
}

/** Crée un brouillon à partir d'un document existant (conversion, duplication ou avoir). */
export async function createFromDocument(db: Executor, actor: Actor, sourceId: string, targetType: DocumentType) {
  const source = await getRow(db, sourceId);
  if (targetType === "Avoir") {
    if (source.type !== "Facture" || source.status !== "Finalisé") throw badRequest("Un avoir se crée à partir d'une facture finalisée.");
  }
  const base = {
    type: targetType,
    clientId: source.clientId,
    items: source.items.map(({ packQuantity: _p, isPricePerKg: _k, ...i }) => i),
    notes: targetType === "Avoir" ? `Avoir sur la facture ${source.number}.` : source.notes,
    sourceDocumentId: source.id,
    sourceOrderIds: source.sourceOrderIds,
    creditedDocumentId: targetType === "Avoir" ? source.id : null,
    reference:
      targetType === "Avoir" ? `Avoir sur ${source.number}` : source.number ? `${source.reference || ""} (réf. ${source.number})`.trim() : source.reference,
  };
  return createDraft(db, actor, base as z.input<typeof documentDraftSchema>);
}

/** Lignes de document à partir de commandes (quantités livrées pour une commande livrée). */
export async function itemsFromOrders(db: Executor, orderIds: string[]) {
  const orderRows = await db.select().from(orders).where(inArray(orders.id, orderIds));
  if (!orderRows.length) throw notFound("Commande introuvable.");
  const productIds = [...new Set(orderRows.flatMap((o) => o.items.map((i) => i.productId)))];
  const productRows = productIds.length ? await db.select().from(products).where(inArray(products.id, productIds)) : [];
  const byId = new Map(productRows.map((p) => [p.id, p]));
  const clientIds = [...new Set(orderRows.map((o) => o.clientId).filter(Boolean))] as string[];
  const clientRows = clientIds.length ? await db.select().from(clients).where(inArray(clients.id, clientIds)) : [];

  const merged = new Map<string, DocumentItem>();
  for (const order of orderRows) {
    const client = clientRows.find((c) => c.id === order.clientId) as unknown as Client | undefined;
    for (const item of order.items) {
      const quantity = order.status === "Livré" ? item.deliveredQuantity ?? 0 : item.originalQuantity;
      if (!quantity) continue;
      const product = byId.get(item.productId);
      const unitPrice =
        item.sellingPrice ??
        (product ? clientUnitPrice(clean(product as unknown as Record<string, unknown>) as unknown as Product, client) : 0);
      const weight = item.actualWeights?.length ? item.actualWeights.reduce((s, w) => s + w, 0) : item.actualWeight;
      const key = `${item.productId}-${!!item.orderAsUnits}`;
      const existing = merged.get(key);
      if (existing) {
        existing.originalQuantity += quantity;
        if (weight) existing.actualWeight = (existing.actualWeight ?? 0) + weight;
      } else {
        merged.set(
          key,
          clean({
            productId: item.productId,
            productName: (product?.invoiceName || item.productName || product?.name || "Produit").toUpperCase(),
            originalQuantity: quantity,
            sellingPrice: unitPrice,
            tva: (item.tva ?? product?.tva ?? "20") as Tva,
            actualWeight: weight,
            orderAsUnits: item.orderAsUnits,
          }) as DocumentItem,
        );
      }
    }
  }
  return {
    items: [...merged.values()],
    clientId: orderRows.find((o) => o.clientId)?.clientId ?? null,
    reference: orderRows.map((o) => o.name || `Commande n°${o.number}`).join(" + "),
  };
}

export async function createFromOrders(db: Executor, actor: Actor, orderIds: string[], type: DocumentType) {
  const { items, clientId, reference } = await itemsFromOrders(db, orderIds);
  return createDraft(db, actor, { type, items, clientId, reference, sourceOrderIds: orderIds });
}
