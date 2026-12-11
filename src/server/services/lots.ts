import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { ProductLot } from "@/lib/types";
import type { Db, Executor } from "../db";
import { clients, productLots, products } from "../db/schema";
import { badRequest, clean, notFound, type Actor } from "../http";
import { logActivity } from "./activity";
import type { NotificationBuffer } from "./notifications";
import { applyStockChange, lotsOf, type LotPlace } from "./stock";

const optionalText = z
  .string()
  .nullish()
  .transform((v) => (v === undefined ? undefined : v?.trim() ? v.trim() : null));
const optionalInt = z.number().int().nullish();

const placeSchema = z.object({
  dlc: optionalText,
  locationId: optionalText,
  aisle: optionalText,
  rack: optionalInt,
  height: optionalInt,
});

export const lotCreateSchema = placeSchema.extend({
  quantity: z.number().finite().positive("La quantité doit être positive."),
  note: optionalText,
});

export const lotUpdateSchema = placeSchema.extend({
  quantity: z.number().finite().min(0).optional(),
  note: optionalText,
});

type LotRow = typeof productLots.$inferSelect;

export function toLot({ createdAt: _c, updatedAt: _u, ...row }: LotRow): ProductLot {
  return clean(row as unknown as Record<string, unknown>) as unknown as ProductLot;
}

/** Lots supplémentaires regroupés par produit, DLC la plus proche d'abord. */
export async function lotsByProduct(db: Executor, productIds?: string[]) {
  if (productIds && !productIds.length) return new Map<string, ProductLot[]>();
  const rows = await db
    .select()
    .from(productLots)
    .where(productIds ? inArray(productLots.productId, productIds) : undefined)
    .orderBy(asc(productLots.createdAt)); // à DLC égale, ordre d'entrée (premier entré, premier sorti)
  const map = new Map<string, ProductLot[]>();
  for (const row of rows) map.set(row.productId, [...(map.get(row.productId) ?? []), toLot(row)]);
  for (const list of map.values()) list.sort((a, b) => (a.dlc ?? "9999").localeCompare(b.dlc ?? "9999"));
  return map;
}

const lotLabel = (place: LotPlace) => (place.dlc ? `DLC ${new Date(place.dlc).toLocaleDateString("fr-FR")}` : "sans DLC");

async function productName(db: Executor, productId: string) {
  const [row] = await db.select({ name: products.name }).from(products).where(eq(products.id, productId));
  if (!row) throw notFound("Produit introuvable.");
  return row.name.toUpperCase();
}

const definedFields = <T extends Record<string, unknown>>(fields: T) => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) out[key] = value;
  return out as Partial<T>;
};

/** Ajoute du stock dans un nouveau lot (ou dans le lot identique existant). */
export async function addLot(db: Db, actor: Actor, notify: NotificationBuffer, productId: string, input: z.input<typeof lotCreateSchema>) {
  const data = lotCreateSchema.parse(input);
  return db.transaction(async (tx) => {
    const name = await productName(tx, productId);
    const { quantity, note, ...place } = data;
    await applyStockChange(tx, actor, notify, {
      productId,
      delta: quantity,
      type: "lot",
      note: note ?? `Ajout ${lotLabel(place)}`,
      lot: { place },
    });
    await logActivity(tx, actor, {
      type: "stock_update",
      entityType: "product",
      entityId: productId,
      details: `« ${name} » : lot ${lotLabel(place)} ajouté (+${quantity}).`,
    });
  });
}

/** Modifie un lot : quantité (mouvement de stock tracé), DLC, emplacement ou note. */
export async function updateLot(
  db: Db,
  actor: Actor,
  notify: NotificationBuffer,
  productId: string,
  lotId: string,
  input: z.input<typeof lotUpdateSchema>,
) {
  const data = lotUpdateSchema.parse(input);
  return db.transaction(async (tx) => {
    const [lot] = await tx
      .select()
      .from(productLots)
      .where(and(eq(productLots.id, lotId), eq(productLots.productId, productId)))
      .for("update");
    if (!lot) throw notFound("Lot introuvable (déjà vidé ou fusionné ?).");
    const name = await productName(tx, productId);
    const { quantity, ...fields } = data;
    const patch = definedFields(fields);
    if (Object.keys(patch).length) await tx.update(productLots).set(patch).where(eq(productLots.id, lotId));
    if (quantity !== undefined && quantity !== lot.quantity) {
      await applyStockChange(tx, actor, notify, {
        productId,
        delta: quantity - lot.quantity,
        type: "lot",
        note: `Lot ${lotLabel({ ...lot, ...patch })} : ${lot.quantity} → ${quantity}`,
        lot: { lotId },
      });
    } else {
      // Pas de mouvement : on touche le produit pour que les listes se rafraîchissent.
      await tx.update(products).set({ updatedAt: new Date() }).where(eq(products.id, productId));
    }
    await logActivity(tx, actor, {
      type: "stock_update",
      entityType: "product",
      entityId: productId,
      details: `« ${name} » : lot ${lotLabel({ ...lot, ...patch })} modifié.`,
    });
  });
}

/**
 * Supprime un lot : `merge` le rattache au lot principal (stock inchangé),
 * `remove` sort sa quantité du stock (mouvement tracé).
 */
export async function deleteLot(db: Db, actor: Actor, notify: NotificationBuffer, productId: string, lotId: string, mode: "merge" | "remove") {
  return db.transaction(async (tx) => {
    const [lot] = await tx
      .select()
      .from(productLots)
      .where(and(eq(productLots.id, lotId), eq(productLots.productId, productId)))
      .for("update");
    if (!lot) throw notFound("Lot introuvable.");
    const name = await productName(tx, productId);
    if (mode === "remove") {
      await applyStockChange(tx, actor, notify, {
        productId,
        delta: -lot.quantity,
        type: "lot",
        note: `Lot ${lotLabel(lot)} retiré du stock`,
        lot: { lotId },
      });
    } else {
      await tx.delete(productLots).where(eq(productLots.id, lotId));
      await tx.update(products).set({ updatedAt: new Date() }).where(eq(products.id, productId));
    }
    await logActivity(tx, actor, {
      type: "stock_update",
      entityType: "product",
      entityId: productId,
      details: `« ${name} » : lot ${lotLabel(lot)} ${mode === "remove" ? `retiré du stock (−${lot.quantity})` : "fusionné avec le lot principal"}.`,
    });
  });
}

/** Lot principal : quantité, DLC et emplacement du stock hors lots supplémentaires. */
export async function updateMainLot(db: Db, actor: Actor, notify: NotificationBuffer, productId: string, input: z.input<typeof lotUpdateSchema>) {
  const data = lotUpdateSchema.parse(input);
  return db.transaction(async (tx) => {
    const [product] = await tx.select().from(products).where(eq(products.id, productId)).for("update");
    if (!product) throw notFound("Produit introuvable.");
    const lots = await lotsOf(tx, productId);
    const main = product.stock - lots.reduce((n, l) => n + l.quantity, 0);
    const { quantity, note: _n, ...fields } = data;
    const extra = definedFields(fields) as Partial<typeof products.$inferInsert>;
    if (quantity !== undefined && quantity !== main) {
      await applyStockChange(tx, actor, notify, {
        productId,
        delta: quantity - main,
        type: "lot",
        note: `Lot principal : ${main} → ${quantity}`,
        extra,
        lot: { main: true },
      });
    } else if (Object.keys(extra).length) {
      await tx.update(products).set(extra).where(eq(products.id, productId));
    }
    await logActivity(tx, actor, {
      type: "stock_update",
      entityType: "product",
      entityId: productId,
      details: `« ${product.name.toUpperCase()} » : lot principal modifié.`,
    });
  });
}

// ---- Entrées / sorties rapides (onglet Réception)

export const QUICK_OUT_REASONS = ["Magasin", "Client", "Casse", "Perte"] as const;
const PROOF_REASONS = new Set(["Casse", "Perte"]);

const quickItemSchema = placeSchema.extend({
  productId: z.string().min(1),
  quantity: z.number().finite().positive(),
  /** Quantité saisie à l'unité pour un produit en pack (convertie en packs pour le stock). */
  asUnits: z.boolean().optional(),
});

export const quickMoveSchema = z
  .object({
    direction: z.enum(["in", "out"]),
    items: z.array(quickItemSchema).min(1, "Ajoutez au moins un produit."),
    reason: z.enum(QUICK_OUT_REASONS).optional(),
    clientId: z.string().min(1).optional(),
    note: z.string().trim().max(500).optional(),
    /** Photos justificatives déjà envoyées (/api/images/…). */
    photos: z.array(z.string().startsWith("/api/images/")).max(10).optional(),
  })
  .refine((d) => d.direction === "in" || !!d.reason, { message: "Indiquez la raison de la sortie.", path: ["reason"] })
  .refine((d) => d.reason !== "Client" || !!d.clientId, { message: "Choisissez le client.", path: ["clientId"] })
  .refine((d) => !d.reason || !PROOF_REASONS.has(d.reason) || (d.photos?.length ?? 0) > 0, {
    message: "Une casse ou une perte doit être justifiée par au moins une photo.",
    path: ["photos"],
  })
  .refine((d) => !d.reason || !PROOF_REASONS.has(d.reason) || (d.note?.length ?? 0) >= 3, {
    message: "Expliquez la casse ou la perte.",
    path: ["note"],
  });

/**
 * Entrée rapide (quelques produits arrivés hors réception) ou sortie rapide
 * (produits pris pour le magasin ou un client particulier). Chaque ligne laisse un mouvement.
 */
export async function quickStockMove(db: Db, actor: Actor, notify: NotificationBuffer, input: z.input<typeof quickMoveSchema>) {
  const data = quickMoveSchema.parse(input);
  return db.transaction(async (tx) => {
    const ids = [...new Set(data.items.map((i) => i.productId))];
    const rows = await tx.select().from(products).where(inArray(products.id, ids));
    const byId = new Map(rows.map((p) => [p.id, p]));
    let clientName: string | undefined;
    if (data.reason === "Client" && data.clientId) {
      const [client] = await tx.select({ name: clients.name }).from(clients).where(eq(clients.id, data.clientId));
      if (!client) throw badRequest("Client introuvable.");
      clientName = client.name;
    }
    const label = data.direction === "in" ? "Entrée rapide" : `Sortie rapide – ${clientName ? `Client ${clientName}` : data.reason}`;
    const names: string[] = [];
    for (const item of data.items) {
      const product = byId.get(item.productId);
      if (!product) throw badRequest("Un des produits n'existe plus.");
      const packs = product.isPack && item.asUnits ? item.quantity / (product.packQuantity || 1) : item.quantity;
      const { productId: _p, quantity: _q, asUnits: _a, ...place } = item;
      await applyStockChange(tx, actor, notify, {
        productId: product.id,
        delta: data.direction === "in" ? packs : -packs,
        type: data.direction === "in" ? "quick_in" : "quick_out",
        referenceType: data.direction === "in" ? "quick_in" : "quick_out",
        referenceLabel: label,
        note: data.note || undefined,
        lot: data.direction === "in" ? { place } : undefined,
        clientId: data.direction === "out" ? data.clientId : undefined,
        attachments: data.direction === "out" ? data.photos : undefined,
      });
      names.push(`${product.name.toUpperCase()} ×${item.quantity}${product.isPack ? (item.asUnits ? " u." : " pack(s)") : ""}`);
    }
    await logActivity(tx, actor, {
      type: "stock_update",
      details: `${label} : ${names.join(", ")}${data.note ? ` (${data.note})` : ""}.`,
    });
    return { count: data.items.length };
  });
}
