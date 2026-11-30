import { desc, eq, gte, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { StockAlert } from "@/lib/types";
import type { Db, Executor } from "../db";
import { products, stockAlerts } from "../db/schema";
import { clean, conflict, notFound, type Actor } from "../http";
import type { NotificationBuffer } from "./notifications";
import { applyStockChange } from "./stock";

export const alertSchema = z.object({
  name: z.string().trim().min(1, "Le nom de l'alerte est obligatoire."),
  items: z.array(z.object({ productId: z.string(), productName: z.string() })).min(1, "Ajoutez au moins un produit."),
});

export const resolveSchema = z.object({
  items: z.array(z.object({ productId: z.string(), stockMagasin: z.number().finite(), stockReserve: z.number().finite() })),
});

type AlertRow = typeof stockAlerts.$inferSelect;
const toAlert = ({ updatedAt: _u, closedAt: _c, ...row }: AlertRow) => clean(row) as unknown as StockAlert;

export async function listAlerts(db: Executor) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const rows = await db
    .select()
    .from(stockAlerts)
    .where(or(eq(stockAlerts.status, "Ouvert"), gte(stockAlerts.date, since)))
    .orderBy(desc(stockAlerts.date));
  return rows.map(toAlert);
}

export async function alertsVersion(db: Executor) {
  const result = await db.execute(sql`select coalesce(extract(epoch from max(updated_at)),0) || ':' || count(*) as v from stock_alerts`);
  return String((result as unknown as { rows: { v: string }[] }).rows[0]?.v ?? "0");
}

export async function createAlert(db: Executor, actor: Actor, input: z.infer<typeof alertSchema>) {
  const [row] = await db.insert(stockAlerts).values({ ...input, creator: actor.name, status: "Ouvert" }).returning();
  return toAlert(row);
}

export async function updateAlert(db: Executor, id: string, input: Partial<z.infer<typeof alertSchema>>) {
  const [row] = await db.update(stockAlerts).set(input).where(eq(stockAlerts.id, id)).returning();
  if (!row) throw notFound("Alerte introuvable.");
  return toAlert(row);
}

export async function deleteAlert(db: Executor, id: string) {
  const deleted = await db.delete(stockAlerts).where(eq(stockAlerts.id, id)).returning({ id: stockAlerts.id });
  if (!deleted.length) throw notFound("Alerte introuvable.");
}

/** Clôture une alerte en enregistrant le stock compté (magasin + réserve). */
export async function resolveAlert(db: Db, actor: Actor, notify: NotificationBuffer, id: string, input: z.infer<typeof resolveSchema>) {
  return db.transaction(async (tx) => {
    const [alert] = await tx.select().from(stockAlerts).where(eq(stockAlerts.id, id)).for("update");
    if (!alert) throw notFound("Alerte introuvable.");
    if (alert.status !== "Ouvert") throw conflict("Cette alerte est déjà clôturée.");
    for (const item of input.items) {
      const [exists] = await tx.select({ id: products.id }).from(products).where(eq(products.id, item.productId));
      if (!exists) continue;
      await applyStockChange(tx, actor, notify, {
        productId: item.productId,
        newStock: item.stockMagasin + item.stockReserve,
        type: "alert_resolution",
        referenceType: "alert",
        referenceId: id,
        referenceLabel: alert.name,
        note: `Magasin : ${item.stockMagasin}, réserve : ${item.stockReserve}`,
        extra: { stockMagasin: item.stockMagasin, stockReserve: item.stockReserve },
      });
    }
    const [row] = await tx.update(stockAlerts).set({ status: "Fermé", closedAt: new Date() }).where(eq(stockAlerts.id, id)).returning();
    return toAlert(row);
  });
}
