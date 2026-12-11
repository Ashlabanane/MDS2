import { and, desc, eq, gte, inArray, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { calculateMargin } from "@/lib/pricing";
import type { Product, Reception, ReceptionItem } from "@/lib/types";
import type { Db, Executor } from "../db";
import { products, receptions, stockMovements, suppliers } from "../db/schema";
import { clean, conflict, notFound, type Actor } from "../http";
import { logActivity } from "./activity";
import type { NotificationBuffer } from "./notifications";
import { applyStockChange, type LotPlace } from "./stock";

export const RECEPTION_STATUSES = ["Demande", "En attente", "Préparation", "Validé"] as const;

export const receptionItemSchema = z.object({
  productId: z.string().min(1),
  productName: z.string().optional().default(""),
  quantity: z.number().finite().min(0),
  dlc: z.string().optional(),
  purchasePrice: z.number().finite().optional(),
  sellingPrice: z.number().finite().optional(),
  receivedQuantity: z.number().finite().min(0).optional(),
  locationId: z.string().optional(),
  aisle: z.string().optional(),
  rack: z.number().int().optional(),
  height: z.number().int().optional(),
  stockM: z.number().optional(),
  stockR: z.number().optional(),
  takenByStoreQuantity: z.number().optional(),
});

export const receptionSaveSchema = z.object({
  items: z.array(receptionItemSchema),
  status: z.enum(["Demande", "En attente", "Préparation"]).default("En attente"),
  name: z.string().trim().optional(),
  note: z.string().optional(),
});

type ReceptionRow = typeof receptions.$inferSelect;

export function toReception({ createdByUserId: _c, ...row }: ReceptionRow): Reception {
  return clean(row as unknown as Record<string, unknown>) as unknown as Reception;
}

function label(row: Pick<ReceptionRow, "name" | "number" | "id">) {
  return row.name?.toUpperCase() || `Réception n°${row.number ?? row.id.slice(0, 5)}`;
}

const cleanItems = (items: z.infer<typeof receptionItemSchema>[]) => items.map((i) => clean(i) as ReceptionItem);

export async function listReceptions(db: Executor, options: { all?: boolean } = {}) {
  const since = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000);
  const rows = await db
    .select()
    .from(receptions)
    .where(options.all ? undefined : or(ne(receptions.status, "Validé"), gte(receptions.date, since)))
    .orderBy(desc(receptions.date));
  return rows.map(toReception);
}

export async function receptionsVersion(db: Executor) {
  const result = await db.execute(sql`select coalesce(extract(epoch from max(updated_at)),0) || ':' || count(*) as v from receptions`);
  return String((result as unknown as { rows: { v: string }[] }).rows[0]?.v ?? "0");
}

async function getRow(db: Executor, id: string, lock = false) {
  const query = db.select().from(receptions).where(eq(receptions.id, id));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw notFound("Réception introuvable.");
  return row;
}

export type PriceValidationResult = {
  reception: Reception;
  priceChanges: { product: Product; supplierName: string }[];
};

/** Applique les nouveaux prix d'achat / de vente et passe la réception en préparation. */
const euro = (n?: number | null) => (n === undefined || n === null ? "—" : `${n.toFixed(2).replace(".", ",")} €`);

export async function validateReceptionPrices(db: Db, actor: Actor, id: string, notify?: NotificationBuffer | null): Promise<PriceValidationResult> {
  return db.transaction(async (tx) => {
    const row = await getRow(tx, id, true);
    if (row.status === "Validé") throw conflict("Réception déjà validée.");
    const ids = row.items.map((i) => i.productId);
    const productRows = ids.length ? await tx.select().from(products).where(inArray(products.id, ids)) : [];
    const supplierRows = await tx.select().from(suppliers);
    const supplierName = (sid?: string | null) => supplierRows.find((s) => s.id === sid)?.name ?? "Fournisseur non spécifié";

    const priceChanges: PriceValidationResult["priceChanges"] = [];
    const changeLines: string[] = [];
    for (const item of row.items) {
      const product = productRows.find((p) => p.id === item.productId);
      if (!product || (item.purchasePrice === undefined && item.sellingPrice === undefined)) continue;
      const purchasePrice = item.purchasePrice ?? product.purchasePrice;
      const sellingPrice = item.sellingPrice ?? product.sellingPrice;
      // Prix identiques : rien à mettre à jour ni d'étiquette à réimprimer.
      if (purchasePrice === product.purchasePrice && sellingPrice === product.sellingPrice) continue;
      const margin = calculateMargin(sellingPrice, purchasePrice, product.tva);
      const [updated] = await tx
        .update(products)
        .set({ purchasePrice, sellingPrice, margin: isNaN(margin) ? null : Math.round(margin * 100) / 100 })
        .where(eq(products.id, product.id))
        .returning();
      priceChanges.push({ product: clean(updated as unknown as Record<string, unknown>) as unknown as Product, supplierName: supplierName(product.supplierId) });
      const parts = [
        purchasePrice !== product.purchasePrice ? `achat ${euro(product.purchasePrice)} → ${euro(purchasePrice)}` : null,
        sellingPrice !== product.sellingPrice ? `vente ${euro(product.sellingPrice)} → ${euro(sellingPrice)}` : null,
      ].filter(Boolean);
      changeLines.push(`${product.name.toUpperCase()} : ${parts.join(", ")}`);
    }
    const [updated] = await tx.update(receptions).set({ status: "Préparation" }).where(eq(receptions.id, id)).returning();
    if (changeLines.length) {
      notify?.emit({
        event: "price_change",
        roles: ["Patron", "Magasin"],
        title: `Changement de prix (${changeLines.length} produit${changeLines.length > 1 ? "s" : ""})`,
        body: `${label(row)} – ${changeLines.slice(0, 5).join(" ; ")}${changeLines.length > 5 ? ` ; et ${changeLines.length - 5} autre(s)` : ""}.`,
        link: `/?tab=reception&reception=${id}`,
      });
    }
    await logActivity(tx, actor, {
      type: "reception",
      entityType: "reception",
      entityId: id,
      details: `${label(row)} : prix validés (${priceChanges.length} produit(s) mis à jour).`,
    });
    return { reception: toReception(updated), priceChanges };
  });
}

export async function createReception(db: Db, actor: Actor, input: z.input<typeof receptionSaveSchema>, notify?: NotificationBuffer | null) {
  const data = receptionSaveSchema.parse(input);
  const [row] = await db
    .insert(receptions)
    .values({
      name: data.name || null,
      note: data.note || null,
      creator: actor.name,
      createdByUserId: actor.userId,
      status: data.status === "Préparation" ? "En attente" : data.status,
      items: cleanItems(data.items),
    })
    .returning();
  if (data.status === "Préparation") return validateReceptionPrices(db, actor, row.id, notify);
  return { reception: toReception(row), priceChanges: [] };
}

export async function updateReception(
  db: Db,
  actor: Actor,
  id: string,
  input: Partial<z.input<typeof receptionSaveSchema>> & { status?: string },
  notify?: NotificationBuffer | null,
) {
  const data = receptionSaveSchema.partial().extend({ status: z.enum(RECEPTION_STATUSES).optional() }).parse(input);
  const row = await getRow(db, id);
  if (row.status === "Validé") throw conflict("Une réception validée ne peut plus être modifiée. Annulez-la d'abord.");
  const patch: Partial<typeof receptions.$inferInsert> = {};
  if (data.items) patch.items = cleanItems(data.items);
  if (data.name !== undefined) patch.name = data.name || null;
  if (data.note !== undefined) patch.note = data.note || null;
  const toPreparation = data.status === "Préparation" && row.status !== "Préparation";
  if (data.status && data.status !== "Validé" && !toPreparation) patch.status = data.status;
  if (Object.keys(patch).length) await db.update(receptions).set(patch).where(eq(receptions.id, id));
  if (toPreparation) return validateReceptionPrices(db, actor, id, notify);
  return { reception: toReception(await getRow(db, id)), priceChanges: [] };
}

export async function deleteReception(db: Executor, id: string) {
  const row = await getRow(db, id);
  if (row.status === "Validé") throw conflict("Une réception validée ne peut pas être supprimée. Annulez-la d'abord.");
  await db.delete(receptions).where(eq(receptions.id, id));
}

export async function setReceptionPrepared(db: Executor, id: string, productId: string, prepared: boolean) {
  const result = await db
    .update(receptions)
    .set({
      preparedItems: prepared
        ? sql`${receptions.preparedItems} || jsonb_build_object(${productId}::text, true)`
        : sql`${receptions.preparedItems} - ${productId}::text`,
    })
    .where(and(eq(receptions.id, id), ne(receptions.status, "Validé")))
    .returning({ preparedItems: receptions.preparedItems });
  if (!result.length) throw conflict("Réception introuvable ou déjà validée.");
  return result[0].preparedItems;
}

/**
 * Finalise la réception : ajoute les quantités reçues au stock (quantité
 * attendue si aucune saisie), met à jour DLC et emplacement.
 */
export async function finalizeReception(
  db: Db,
  actor: Actor,
  notify: NotificationBuffer,
  id: string,
  itemsInput?: z.infer<typeof receptionItemSchema>[],
) {
  return db.transaction(async (tx) => {
    const row = await getRow(tx, id, true);
    if (row.status === "Validé") throw conflict("Cette réception est déjà validée : le stock a déjà été mis à jour.");
    const items = itemsInput ? cleanItems(itemsInput) : row.items;
    const name = label(row);

    const finalItems: ReceptionItem[] = [];
    for (const item of items) {
      const received = item.receivedQuantity ?? item.quantity;
      // DLC / emplacement différents du stock en place : la marchandise reçue forme un lot à part.
      const place: LotPlace = {};
      if (item.dlc) place.dlc = item.dlc;
      if (item.locationId) place.locationId = item.locationId;
      if (item.aisle) place.aisle = item.aisle;
      if (item.rack) place.rack = item.rack;
      if (item.height) place.height = item.height;
      const [exists] = await tx.select({ id: products.id }).from(products).where(eq(products.id, item.productId));
      if (exists) {
        await applyStockChange(tx, actor, notify, {
          productId: item.productId,
          delta: received,
          type: "reception",
          referenceType: "reception",
          referenceId: id,
          referenceLabel: name,
          lot: { place },
        });
      }
      finalItems.push({ ...item, receivedQuantity: received });
    }

    const isPartial = finalItems.some((i) => (i.receivedQuantity ?? i.quantity) < i.quantity);
    const [updated] = await tx
      .update(receptions)
      .set({ status: "Validé", items: finalItems, isPartial, validatedAt: new Date() })
      .where(eq(receptions.id, id))
      .returning();
    await logActivity(tx, actor, { type: "reception", entityType: "reception", entityId: id, details: `${name} validée, stock mis à jour.` });
    notify.emit({
      event: "reception_validated",
      roles: ["Patron", "Magasin"],
      title: isPartial ? "Nouvel arrivage (partiel)" : "Nouvel arrivage",
      body: `${name} : ${finalItems
        .slice(0, 6)
        .map((i) => `${i.productName || "?"} ×${i.receivedQuantity ?? i.quantity}`)
        .join(", ")}${finalItems.length > 6 ? ` et ${finalItems.length - 6} autre(s)` : ""}.`,
      link: `/?tab=reception&reception=${id}`,
    });
    return toReception(updated);
  });
}

/**
 * Annule une réception validée : rejoue en sens inverse chaque mouvement de
 * stock qu'elle a créé, puis la repasse « En attente ».
 */
export async function cancelReception(db: Db, actor: Actor, notify: NotificationBuffer, id: string) {
  return db.transaction(async (tx) => {
    const row = await getRow(tx, id, true);
    if (row.status !== "Validé") throw conflict("Seule une réception validée peut être annulée.");
    const name = label(row);

    const movements = await tx
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.referenceType, "reception"), eq(stockMovements.referenceId, id)));
    const net = new Map<string, number>();
    for (const m of movements) net.set(m.productId, (net.get(m.productId) ?? 0) + m.quantity);
    if (!movements.length) {
      // Réception antérieure au journal des mouvements : on se base sur les quantités reçues.
      for (const item of row.items) net.set(item.productId, (net.get(item.productId) ?? 0) + (item.receivedQuantity ?? item.quantity));
    }

    for (const [productId, quantity] of net) {
      if (!quantity) continue;
      const [exists] = await tx.select({ id: products.id }).from(products).where(eq(products.id, productId));
      if (!exists) continue;
      await applyStockChange(tx, actor, notify, {
        productId,
        delta: -quantity,
        type: "reception_cancel",
        referenceType: "reception_cancel",
        referenceId: id,
        referenceLabel: name,
        // Marchandise déjà sortie : on retire ce qui reste, sans passer sous 0.
        onShortage: "clamp",
      });
    }

    const [updated] = await tx
      .update(receptions)
      .set({ status: "En attente", preparedItems: {}, validatedAt: null, isPartial: false })
      .where(eq(receptions.id, id))
      .returning();
    await logActivity(tx, actor, { type: "reception", entityType: "reception", entityId: id, details: `${name} annulée, stock rétabli.` });
    return toReception(updated);
  });
}

/** Ajoute un produit au bon de demande ouvert de son fournisseur (créé si besoin). */
export async function demandProduct(db: Db, actor: Actor, productId: string, quantity: number) {
  return db.transaction(async (tx) => {
    const [product] = await tx.select().from(products).where(eq(products.id, productId));
    if (!product) throw notFound("Produit introuvable.");
    if (!product.supplierId) throw conflict("Ce produit n'a pas de fournisseur principal.");
    const [supplier] = await tx.select().from(suppliers).where(eq(suppliers.id, product.supplierId));
    if (!supplier) throw conflict("Fournisseur introuvable.");
    const name = `Demande ${supplier.name}`;
    const [existing] = await tx
      .select()
      .from(receptions)
      .where(and(eq(receptions.status, "Demande"), eq(receptions.name, name)))
      .limit(1)
      .for("update");
    if (existing) {
      const items = [...existing.items];
      const index = items.findIndex((i) => i.productId === productId);
      if (index > -1) items[index] = { ...items[index], quantity: items[index].quantity + quantity };
      else items.push({ productId, productName: product.name.toUpperCase(), quantity });
      const [updated] = await tx.update(receptions).set({ items }).where(eq(receptions.id, existing.id)).returning();
      return toReception(updated);
    }
    const [created] = await tx
      .insert(receptions)
      .values({
        name,
        creator: actor.name,
        createdByUserId: actor.userId,
        status: "Demande",
        items: [{ productId, productName: product.name.toUpperCase(), quantity }],
      })
      .returning();
    return toReception(created);
  });
}
