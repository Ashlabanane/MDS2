import { eq } from "drizzle-orm";
import type { StockMovementType } from "@/lib/types";
import type { Executor } from "../db";
import { products, stockAlerts, stockMovements } from "../db/schema";
import { notFound, type Actor } from "../http";
import type { NotificationBuffer } from "./notifications";
import { getSettings } from "./settings";

type ProductPatch = Partial<typeof products.$inferInsert>;

export type StockChange = {
  productId: string;
  /** Variation (+/-) ou nouvelle valeur absolue. */
  delta?: number;
  newStock?: number;
  type: StockMovementType;
  referenceType?: string;
  referenceId?: string;
  referenceLabel?: string;
  note?: string;
  /** Autres champs produit à mettre à jour dans la même écriture. */
  extra?: ProductPatch;
};

const roundStock = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Seul point d'entrée pour modifier un stock : verrouille la ligne produit,
 * applique la variation, écrit le mouvement et déclenche les alertes de seuil.
 * Le stock peut devenir négatif : l'écart est conservé et visible.
 */
export async function applyStockChange(db: Executor, actor: Actor, notify: NotificationBuffer | null, change: StockChange) {
  const [product] = await db.select().from(products).where(eq(products.id, change.productId)).for("update");
  if (!product) throw notFound(`Produit introuvable (${change.productId}).`);

  const before = product.stock ?? 0;
  const after = roundStock(change.newStock !== undefined ? change.newStock : before + (change.delta ?? 0));

  await db
    .update(products)
    .set({ ...(change.extra ?? {}), stock: after })
    .where(eq(products.id, product.id));

  if (after !== before) {
    await db.insert(stockMovements).values({
      productId: product.id,
      productName: product.name,
      type: change.type,
      quantity: roundStock(after - before),
      stockBefore: before,
      stockAfter: after,
      referenceType: change.referenceType,
      referenceId: change.referenceId,
      referenceLabel: change.referenceLabel,
      userId: actor.userId,
      userName: actor.name,
      note: change.note,
    });

    const { lowStockThreshold } = await getSettings(db);
    if (before < lowStockThreshold && after > before) {
      await db.insert(stockAlerts).values({
        name: `Retour en stock: ${product.name.toUpperCase()}`,
        creator: actor.name,
        status: "Ouvert",
        items: [{ productId: product.id, productName: product.name }],
      });
    }
    if (before > lowStockThreshold && after <= lowStockThreshold) {
      notify?.emit({
        event: "low_stock",
        roles: ["Patron"],
        title: "Stock bas",
        body: `${product.name.toUpperCase()} : ${after} restant(s).`,
        link: "/?tab=products",
      });
    }
  }

  return { before, after, product };
}
