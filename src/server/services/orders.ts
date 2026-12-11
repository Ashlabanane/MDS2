import { and, desc, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Order, OrderItem, OrderStatus } from "@/lib/types";
import type { Db, Executor } from "../db";
import { orders, products } from "../db/schema";
import { badRequest, clean, conflict, notFound, type Actor } from "../http";
import { logActivity } from "./activity";
import type { NotificationBuffer } from "./notifications";
import { getSettings } from "./settings";
import { applyStockChange } from "./stock";
import type { SyncDelta } from "./sync";
import { tvaSchema } from "./products";

export const ORDER_STATUSES = ["Panier", "En attente", "Validé", "Refusé", "Livré"] as const;
const statusSchema = z.enum(ORDER_STATUSES);

export const orderItemSchema = z.object({
  productId: z.string().min(1),
  productName: z.string().optional().default(""),
  originalQuantity: z.number().finite().min(0),
  deliveredQuantity: z.number().finite().min(0).optional(),
  orderAsUnits: z.boolean().optional(),
  sellingPrice: z.number().finite().optional(),
  tva: tvaSchema.optional(),
  actualWeight: z.number().finite().optional(),
  actualWeights: z.array(z.number().finite()).optional(),
  dlc: z.string().optional(),
  locationId: z.string().optional(),
  aisle: z.string().optional(),
  rack: z.number().int().optional(),
  height: z.number().int().optional(),
});

export const orderCreateSchema = z.object({
  items: z.array(orderItemSchema),
  status: statusSchema.default("Panier"),
  name: z.string().trim().optional(),
  clientId: z.string().optional(),
  note: z.string().optional(),
  requestedDeliveryDate: z.string().datetime({ offset: true }).optional(),
});

export const orderUpdateSchema = z.object({
  items: z.array(orderItemSchema).optional(),
  status: statusSchema.optional(),
  name: z.string().trim().nullish(),
  note: z.string().nullish(),
  isAcknowledged: z.boolean().optional(),
  clientId: z.string().nullish(),
});

type OrderRow = typeof orders.$inferSelect;

export function toOrder({ createdByUserId: _c, ...row }: OrderRow): Order {
  return clean(row as unknown as Record<string, unknown>) as unknown as Order;
}

/**
 * Retire les clés vides des lignes et complète nom / prix / TVA depuis la fiche produit.
 * Un produit en stand-by ne peut pas être ajouté ; une ligne déjà présente dans `previous` reste modifiable.
 */
async function normalizeItems(db: Executor, items: z.infer<typeof orderItemSchema>[], previous: OrderItem[] = []): Promise<OrderItem[]> {
  const ids = [...new Set(items.map((i) => i.productId))];
  const rows = ids.length
    ? await db
        .select({ id: products.id, name: products.name, sellingPrice: products.sellingPrice, tva: products.tva, isStandby: products.isStandby })
        .from(products)
        .where(inArray(products.id, ids))
    : [];
  const byId = new Map(rows.map((p) => [p.id, p]));
  const known = new Set(previous.map((i) => i.productId));
  const blocked = rows.filter((p) => p.isStandby && !known.has(p.id));
  if (blocked.length) {
    throw badRequest(`Produit en stand-by, impossible à commander : ${blocked.map((p) => p.name.trim().toUpperCase()).join(", ")}.`);
  }
  return items.map((item) => {
    const product = byId.get(item.productId);
    return clean({
      ...item,
      productName: (item.productName || product?.name || "PRODUIT INCONNU").trim().toUpperCase(),
      sellingPrice: item.sellingPrice ?? product?.sellingPrice ?? undefined,
      tva: item.tva ?? product?.tva ?? undefined,
    }) as OrderItem;
  });
}

export async function listOrders(db: Executor, options: { includeArchived?: boolean; clientId?: string } = {}) {
  const filters = [];
  if (!options.includeArchived) filters.push(isNull(orders.archivedAt));
  if (options.clientId) filters.push(eq(orders.clientId, options.clientId));
  const rows = await db
    .select()
    .from(orders)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(orders.date));
  return rows.map(toOrder);
}

/** Commandes modifiées depuis `after` ; celles archivées entre-temps sont à retirer de la liste. */
export async function ordersDelta(db: Executor, after: Date): Promise<SyncDelta<Order>> {
  const [rows, meta] = await Promise.all([
    db.select().from(orders).where(gt(orders.updatedAt, after)).orderBy(desc(orders.date)),
    db.execute(sql`select now() as now, (select count(*)::int from orders where archived_at is null) as n`),
  ]);
  const row = (meta as unknown as { rows: { now: string | Date; n: number }[] }).rows[0];
  return {
    changed: rows.filter((r) => !r.archivedAt).map(toOrder),
    removed: rows.filter((r) => r.archivedAt).map((r) => r.id),
    count: Number(row.n),
    serverTime: new Date(row.now).toISOString(),
  };
}

export async function ordersVersion(db: Executor) {
  const result = await db.execute(
    sql`select coalesce(extract(epoch from max(updated_at)),0) || ':' || count(*) as v from orders where archived_at is null`,
  );
  return String((result as unknown as { rows: { v: string }[] }).rows[0]?.v ?? "0");
}

/** Version des commandes d'un client (portail Pro, ETag). */
export async function clientOrdersVersion(db: Executor, clientId: string) {
  const result = await db.execute(
    sql`select coalesce(extract(epoch from max(updated_at)),0) || ':' || count(*) as v from orders where client_id = ${clientId}`,
  );
  return `pro-orders-${clientId}-${String((result as unknown as { rows: { v: string }[] }).rows[0]?.v ?? "0")}`;
}

export async function getOrderRow(db: Executor, id: string, lock = false) {
  const query = db.select().from(orders).where(eq(orders.id, id));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw notFound("Commande introuvable.");
  return row;
}

export async function getOrder(db: Executor, id: string) {
  return toOrder(await getOrderRow(db, id));
}

function orderLabel(row: Pick<OrderRow, "name" | "number" | "id">) {
  return row.name?.toUpperCase() || `Commande n°${row.number ?? row.id.slice(0, 5)}`;
}

function emitStatusEvents(notify: NotificationBuffer, row: OrderRow, status: OrderStatus) {
  const label = orderLabel(row);
  const creator = row.createdByUserId ? [row.createdByUserId] : [];
  if (status === "En attente") {
    notify.emit({
      event: row.clientId ? "pro_order_placed" : "order_submitted",
      roles: ["Patron", "Magasin"],
      title: row.clientId ? "Nouvelle commande pro" : "Commande à valider",
      body: `${label} (${row.requester}) attend une validation.`,
      link: "/?tab=orders&orderStatus=En%20attente",
    });
  } else if (status === "Validé") {
    notify.emit({
      event: "order_validated",
      roles: ["Dépôt"],
      userIds: creator,
      clientId: row.clientId ?? undefined,
      title: "Commande validée",
      body: `${label} est validée et prête à être préparée.`,
      link: row.clientId ? "/pro/orders" : "/?tab=orders&orderStatus=Valid%C3%A9",
    });
  } else if (status === "Refusé") {
    notify.emit({
      event: "order_validated",
      userIds: creator,
      clientId: row.clientId ?? undefined,
      title: "Commande refusée",
      body: `${label} a été refusée.`,
      link: row.clientId ? "/pro/orders" : "/?tab=orders&orderStatus=Refus%C3%A9",
    });
  }
}

export async function createOrder(
  db: Db,
  actor: Actor,
  notify: NotificationBuffer,
  input: z.input<typeof orderCreateSchema>,
): Promise<Order> {
  const data = orderCreateSchema.parse(input);
  return db.transaction(async (tx) => {
    const items = await normalizeItems(tx, data.items);
    const [row] = await tx
      .insert(orders)
      .values({
        name: data.name || null,
        requester: actor.name,
        requesterRole: actor.role,
        createdByUserId: actor.userId,
        clientId: data.clientId ?? actor.clientId ?? null,
        status: data.status,
        items,
        note: data.note,
        requestedDeliveryDate: data.requestedDeliveryDate ? new Date(data.requestedDeliveryDate) : null,
        validationDate: data.status === "Validé" ? new Date() : null,
      })
      .returning();
    if (data.status !== "Panier") emitStatusEvents(notify, row, data.status);
    return toOrder(row);
  });
}

export async function updateOrder(
  db: Db,
  actor: Actor,
  notify: NotificationBuffer,
  id: string,
  input: z.infer<typeof orderUpdateSchema>,
): Promise<Order> {
  return db.transaction(async (tx) => {
    const row = await getOrderRow(tx, id, true);
    const patch: Partial<typeof orders.$inferInsert> = {};
    if (input.items !== undefined) {
      if (row.status === "Livré") throw conflict("Une commande livrée ne peut plus être modifiée.");
      patch.items = await normalizeItems(tx, input.items, row.items);
    }
    if (input.name !== undefined) patch.name = input.name || null;
    if (input.note !== undefined) patch.note = input.note || null;
    if (input.isAcknowledged !== undefined) patch.isAcknowledged = input.isAcknowledged;
    if (input.clientId !== undefined) patch.clientId = input.clientId || null;
    if (input.status && input.status !== row.status) {
      if (input.status === "Livré") throw badRequest("Utilisez la préparation pour livrer une commande.");
      if (row.status === "Livré") throw conflict("Cette commande est déjà livrée.");
      patch.status = input.status;
      if (input.status === "Validé") patch.validationDate = new Date();
      await logActivity(tx, actor, {
        type: "order_status",
        entityType: "order",
        entityId: id,
        details: `${orderLabel(row)} : ${row.status} → ${input.status}.`,
      });
      emitStatusEvents(notify, row, input.status);
    }
    if (!Object.keys(patch).length) return toOrder(row);
    const [updated] = await tx.update(orders).set(patch).where(eq(orders.id, id)).returning();
    return toOrder(updated);
  });
}

export async function deleteOrder(db: Executor, id: string) {
  const row = await getOrderRow(db, id);
  if (!["Panier", "En attente", "Refusé"].includes(row.status)) {
    throw conflict("Seules les commandes en panier, en attente ou refusées peuvent être supprimées.");
  }
  await db.delete(orders).where(eq(orders.id, id));
}

/** Coche / décoche un produit préparé (mise à jour atomique, plusieurs préparateurs possibles). */
export async function setOrderPrepared(db: Executor, id: string, productId: string, prepared: boolean) {
  const result = prepared
    ? await db
        .update(orders)
        .set({ preparedItems: sql`${orders.preparedItems} || jsonb_build_object(${productId}::text, true)` })
        .where(and(eq(orders.id, id), ne(orders.status, "Livré")))
        .returning({ preparedItems: orders.preparedItems })
    : await db
        .update(orders)
        .set({ preparedItems: sql`${orders.preparedItems} - ${productId}::text` })
        .where(and(eq(orders.id, id), ne(orders.status, "Livré")))
        .returning({ preparedItems: orders.preparedItems });
  if (!result.length) throw conflict("Commande introuvable ou déjà livrée.");
  return result[0].preparedItems;
}

/** Ajoute (ou fixe) une quantité dans le panier courant de l'utilisateur. */
export async function addToCart(
  db: Db,
  actor: Actor,
  input: { productId: string; quantity: number; orderAsUnits: boolean },
): Promise<Order | null> {
  return db.transaction(async (tx) => {
    const isCaucri = actor.role === "Caucri";
    const candidates = await tx
      .select()
      .from(orders)
      .where(
        isCaucri
          ? and(
              or(eq(orders.requesterRole, "Caucri"), eq(orders.requester, "Caucri")),
              inArray(orders.status, ["Panier", "En attente"]),
            )
          : and(eq(orders.status, "Panier"), isNull(orders.name), isNull(orders.clientId)),
      )
      .orderBy(desc(orders.date))
      .limit(1)
      .for("update");
    const target = candidates[0];
    const items: OrderItem[] = target ? [...target.items] : [];
    const index = items.findIndex((i) => i.productId === input.productId && !!i.orderAsUnits === input.orderAsUnits);

    if (input.quantity <= 0) {
      if (index > -1) items.splice(index, 1);
    } else if (index > -1) {
      items[index] = { ...items[index], originalQuantity: input.quantity };
    } else {
      items.push({ productId: input.productId, productName: "", originalQuantity: input.quantity, orderAsUnits: input.orderAsUnits });
    }
    const normalized = await normalizeItems(tx, items as z.infer<typeof orderItemSchema>[], target?.items ?? []);

    if (target) {
      const [updated] = await tx.update(orders).set({ items: normalized }).where(eq(orders.id, target.id)).returning();
      return toOrder(updated);
    }
    if (input.quantity <= 0) return null;
    let name: string | null = null;
    if (isCaucri) {
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(or(eq(orders.requesterRole, "Caucri"), eq(orders.requester, "Caucri")));
      name = `Caucri - ${count + 1}`;
    }
    const [created] = await tx
      .insert(orders)
      .values({
        name,
        requester: actor.name,
        requesterRole: actor.role,
        createdByUserId: actor.userId,
        status: "Panier",
        items: normalized,
      })
      .returning();
    return toOrder(created);
  });
}

/** Reporte une ligne vers le panier interne courant (créé si besoin). */
export async function reportOrderItem(db: Db, actor: Actor, orderId: string, key: { productId: string; orderAsUnits?: boolean }) {
  return db.transaction(async (tx) => {
    const row = await getOrderRow(tx, orderId, true);
    if (row.status === "Livré") throw conflict("Commande déjà livrée.");
    const same = (i: OrderItem) => i.productId === key.productId && !!i.orderAsUnits === !!key.orderAsUnits;
    const item = row.items.find(same);
    if (!item) throw notFound("Ligne introuvable dans la commande.");
    await tx.update(orders).set({ items: row.items.filter((i) => !same(i)) }).where(eq(orders.id, orderId));

    const [target] = await tx
      .select()
      .from(orders)
      .where(and(inArray(orders.status, ["Panier", "En attente"]), isNull(orders.name), isNull(orders.clientId), ne(orders.id, orderId)))
      .orderBy(desc(orders.date))
      .limit(1)
      .for("update");
    const moved: OrderItem = { ...item, deliveredQuantity: undefined, actualWeights: undefined };
    if (target) {
      const items = [...target.items];
      const index = items.findIndex(same);
      if (index > -1) items[index] = { ...items[index], originalQuantity: items[index].originalQuantity + item.originalQuantity };
      else items.push(clean(moved) as OrderItem);
      await tx.update(orders).set({ items }).where(eq(orders.id, target.id));
    } else {
      await tx.insert(orders).values({
        requester: actor.name,
        requesterRole: actor.role,
        createdByUserId: actor.userId,
        status: "Panier",
        items: [clean(moved) as OrderItem],
      });
    }
    return getOrder(tx, orderId);
  });
}

/**
 * Livre une commande : décrémente le stock des lignes préparées, enregistre
 * les mouvements et passe la commande en « Livré ». Refuse une double livraison.
 */
export async function deliverOrder(
  db: Db,
  actor: Actor,
  notify: NotificationBuffer,
  id: string,
  options: { force?: boolean; items?: z.infer<typeof orderItemSchema>[] } = {},
): Promise<Order> {
  return db.transaction(async (tx) => {
    const row = await getOrderRow(tx, id, true);
    if (row.status === "Livré") throw conflict("Cette commande a déjà été livrée.");
    if (row.status !== "Validé") throw conflict("Seule une commande validée peut être livrée.");
    const items = options.items ? await normalizeItems(tx, options.items, row.items) : row.items;
    const prepared = row.preparedItems ?? {};

    const productIds = [...new Set(items.map((i) => i.productId))];
    const productRows = productIds.length ? await tx.select().from(products).where(inArray(products.id, productIds)) : [];
    const byId = new Map(productRows.map((p) => [p.id, p]));

    if (!options.force) {
      const missing = items.filter((i) => !prepared[i.productId] && (byId.get(i.productId)?.stock ?? 0) > 0);
      if (missing.length) {
        throw conflict(`${missing.length} produit(s) ne sont pas encore préparés : ${missing.map((m) => m.productName).join(", ")}.`);
      }
    }

    const finalItems: OrderItem[] = items.map((item) =>
      prepared[item.productId]
        ? { ...item, deliveredQuantity: item.deliveredQuantity ?? item.originalQuantity }
        : { ...item, deliveredQuantity: 0 },
    );

    const label = orderLabel(row);
    for (const item of finalItems) {
      const product = byId.get(item.productId);
      const delivered = item.deliveredQuantity ?? 0;
      if (!product || delivered <= 0) continue;
      const decrement = product.isPack && item.orderAsUnits ? delivered / (product.packQuantity || 1) : delivered;
      await applyStockChange(tx, actor, notify, {
        productId: product.id,
        delta: -decrement,
        type: "delivery",
        referenceType: "order",
        referenceId: id,
        referenceLabel: label,
        onShortage: "clamp",
      });
    }

    const isPartial = finalItems.some((i) => (i.deliveredQuantity ?? 0) < i.originalQuantity);
    const [updated] = await tx
      .update(orders)
      .set({ items: finalItems, status: "Livré", isPartial, deliveredAt: new Date() })
      .where(eq(orders.id, id))
      .returning();
    await logActivity(tx, actor, {
      type: "order_status",
      entityType: "order",
      entityId: id,
      details: `${label} livrée${isPartial ? " partiellement" : ""}${options.force ? " (livraison forcée)" : ""}.`,
    });
    notify.emit({
      event: "order_delivered",
      userIds: row.createdByUserId ? [row.createdByUserId] : [],
      roles: isPartial ? ["Patron"] : undefined,
      clientId: row.clientId ?? undefined,
      title: isPartial ? "Commande livrée partiellement" : "Commande livrée",
      body: `${label} a été livrée${isPartial ? " partiellement" : ""}.`,
      link: row.clientId ? "/pro/orders" : "/?tab=orders&orderStatus=Livr%C3%A9",
    });
    return toOrder(updated);
  });
}

/** Archive les commandes livrées ou refusées plus anciennes que N jours (rien n'est supprimé). */
export async function archiveOldOrders(db: Executor, days: number) {
  const limit = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const archived = await db
    .update(orders)
    .set({ archivedAt: new Date() })
    .where(
      and(
        isNull(orders.archivedAt),
        inArray(orders.status, ["Livré", "Refusé"]),
        lt(sql`coalesce(${orders.deliveredAt}, ${orders.date})`, limit),
      ),
    )
    .returning({ id: orders.id });
  return archived.length;
}

let lastAutoArchive = 0;

/** Archivage automatique, au plus une fois par heure. */
export async function autoArchiveOrders(db: Executor) {
  if (Date.now() - lastAutoArchive < 60 * 60 * 1000) return;
  lastAutoArchive = Date.now();
  const { archiveAfterDays } = await getSettings(db);
  if (archiveAfterDays > 0) await archiveOldOrders(db, archiveAfterDays);
}

export async function unarchiveOrder(db: Executor, id: string) {
  await db.update(orders).set({ archivedAt: null }).where(eq(orders.id, id));
}
