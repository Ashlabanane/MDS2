import { asc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { calculateMargin, lineUnits } from "@/lib/pricing";
import type { Product, ProductStats } from "@/lib/types";
import type { Db, Executor } from "../db";
import { categories, orders, products } from "../db/schema";
import { clean, notFound, type Actor } from "../http";
import { logActivity } from "./activity";
import { storeDataUrlImage } from "./images";
import type { NotificationBuffer } from "./notifications";
import { lotsByProduct } from "./lots";
import type { SyncDelta } from "./sync";
import { applyStockChange } from "./stock";

export const PLACEHOLDER_IMAGE = "/placeholder.svg";

const optionalText = z
  .string()
  .nullish()
  .transform((v) => (v === undefined ? undefined : v?.trim() ? v.trim() : null));
const optionalNumber = z.number().finite().nullish();
const optionalInt = z.number().int().nullish();

export const tvaSchema = z.enum(["5.5", "10", "20"]);

export const productFieldsSchema = z.object({
  name: z.string().trim().min(1, "Le nom est obligatoire."),
  invoiceName: optionalText,
  categoryId: optionalText,
  subCategoryId: optionalText,
  stockMagasin: optionalNumber,
  stockReserve: optionalNumber,
  image: optionalText,
  isPack: z.boolean().optional(),
  packQuantity: optionalInt,
  isPricePerKg: z.boolean().optional(),
  barcode1: optionalText,
  barcode2: optionalText,
  cartonBarcode1: optionalText,
  cartonBarcode2: optionalText,
  locationId: optionalText,
  aisle: optionalText,
  rack: optionalInt,
  height: optionalInt,
  supplierId: optionalText,
  rayonId: optionalText,
  dlc: optionalText,
  purchasePrice: optionalNumber,
  sellingPrice: optionalNumber,
  tva: tvaSchema.nullish(),
  weight: optionalNumber,
  fragile: z.boolean().optional(),
  itemsPerPallet: optionalNumber,
  isStandby: z.boolean().optional(),
  secondarySuppliers: z.array(z.object({ supplierId: z.string(), purchasePrice: z.number() })).optional(),
});

export const productCreateSchema = productFieldsSchema.extend({ stock: z.number().finite().min(0, "Le stock ne peut pas être négatif.").optional() });
export const productUpdateSchema = productFieldsSchema.partial().extend({
  stock: z.number().finite().min(0, "Le stock ne peut pas être négatif.").optional(),
  movementType: z.enum(["adjustment", "inventory"]).optional(),
  movementNote: z.string().optional(),
});

type ProductRow = typeof products.$inferSelect;
type CategoryRow = typeof categories.$inferSelect;

export function toProduct(row: ProductRow, categoryMap: Map<string, CategoryRow>): Product {
  const { createdAt: _c, ...rest } = row;
  return clean({
    ...rest,
    image: row.image ?? PLACEHOLDER_IMAGE,
    category: row.categoryId ? categoryMap.get(row.categoryId)?.name : undefined,
    subCategory: row.subCategoryId ? categoryMap.get(row.subCategoryId)?.name : undefined,
  }) as unknown as Product;
}

async function categoryMap(db: Executor) {
  const rows = await db.select().from(categories);
  return new Map(rows.map((c) => [c.id, c]));
}

export async function listProducts(db: Executor): Promise<Product[]> {
  const [rows, cats, lots] = await Promise.all([db.select().from(products).orderBy(asc(products.name)), categoryMap(db), lotsByProduct(db)]);
  return rows.map((r) => withLots(toProduct(r, cats), lots));
}

export async function getProduct(db: Executor, id: string): Promise<Product> {
  const [row] = await db.select().from(products).where(eq(products.id, id));
  if (!row) throw notFound("Produit introuvable.");
  return withLots(toProduct(row, await categoryMap(db)), await lotsByProduct(db, [id]));
}

/**
 * Produits modifiés depuis `after` (stock, prix, lots… : tout passe par products.updated_at).
 * Catégories modifiées entre-temps : `full`, car leurs noms sont recopiés dans chaque produit.
 */
export async function productsDelta(db: Executor, after: Date): Promise<SyncDelta<Product>> {
  const meta = await db.execute(
    sql`select now() as now, (select count(*)::int from products) as n, exists(select 1 from categories where updated_at > ${after}) as cat`,
  );
  const row = (meta as unknown as { rows: { now: string | Date; n: number; cat: boolean }[] }).rows[0];
  const serverTime = new Date(row.now).toISOString();
  if (row.cat) return { full: true, serverTime };
  const rows = await db.select().from(products).where(gt(products.updatedAt, after)).orderBy(asc(products.name));
  if (!rows.length) return { changed: [], count: Number(row.n), serverTime };
  const [cats, lots] = await Promise.all([categoryMap(db), lotsByProduct(db, rows.map((r) => r.id))]);
  return { changed: rows.map((r) => withLots(toProduct(r, cats), lots)), count: Number(row.n), serverTime };
}

function withLots(product: Product, lots: Map<string, Product["lots"]>): Product {
  const list = lots.get(product.id);
  return list?.length ? { ...product, lots: list } : product;
}

/** Version du catalogue produits (sert d'ETag). */
export async function productsVersion(db: Executor): Promise<string> {
  const result = await db.execute(sql`
    select
      (select coalesce(extract(epoch from max(updated_at)), 0) from products) as p,
      (select count(*) from products) as n,
      (select coalesce(extract(epoch from max(updated_at)), 0) from categories) as c`);
  const row = (result as unknown as { rows: Record<string, unknown>[] }).rows[0] ?? {};
  return `${row.p}-${row.n}-${row.c}`;
}

function computeMargin(values: { sellingPrice?: number | null; purchasePrice?: number | null; tva?: string | null }) {
  const m = calculateMargin(values.sellingPrice, values.purchasePrice, values.tva);
  return isNaN(m) ? null : Math.round(m * 100) / 100;
}

async function resolveImage(db: Executor, image: string | null | undefined) {
  if (image && image.startsWith("data:")) return storeDataUrlImage(db, image);
  return image;
}

export async function createProduct(
  db: Db,
  actor: Actor,
  notify: NotificationBuffer,
  input: z.infer<typeof productCreateSchema>,
): Promise<Product> {
  return db.transaction(async (tx) => {
    const { stock, ...fields } = input;
    const id = crypto.randomUUID();
    await tx.insert(products).values({
      ...fields,
      id,
      name: fields.name,
      image: await resolveImage(tx, fields.image),
      stock: 0,
      margin: computeMargin(fields),
      secondarySuppliers: fields.secondarySuppliers ?? [],
    } as typeof products.$inferInsert);
    if (stock && stock !== 0) {
      await applyStockChange(tx, actor, notify, { productId: id, newStock: stock, type: "creation", note: "Stock initial" });
    }
    await logActivity(tx, actor, {
      type: "product_created",
      entityType: "product",
      entityId: id,
      details: `Produit « ${fields.name.toUpperCase()} » créé.`,
    });
    return getProduct(tx, id);
  });
}

export async function updateProduct(
  db: Db,
  actor: Actor,
  notify: NotificationBuffer,
  id: string,
  input: z.infer<typeof productUpdateSchema>,
): Promise<Product> {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(products).where(eq(products.id, id)).for("update");
    if (!existing) throw notFound("Produit introuvable.");
    const { stock, movementType, movementNote, ...fields } = input;

    const patch: Partial<typeof products.$inferInsert> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) (patch as Record<string, unknown>)[key] = value;
    }
    if ("image" in patch) patch.image = await resolveImage(tx, patch.image);

    if ("sellingPrice" in patch || "purchasePrice" in patch || "tva" in patch) {
      patch.margin = computeMargin({
        sellingPrice: "sellingPrice" in patch ? patch.sellingPrice : existing.sellingPrice,
        purchasePrice: "purchasePrice" in patch ? patch.purchasePrice : existing.purchasePrice,
        tva: "tva" in patch ? patch.tva : existing.tva,
      });
    }

    const label = (patch.name ?? existing.name).trim().toUpperCase();
    if (stock !== undefined && stock !== existing.stock) {
      await applyStockChange(tx, actor, notify, {
        productId: id,
        newStock: stock,
        type: movementType ?? "adjustment",
        note: movementNote,
        extra: patch,
      });
    } else if (Object.keys(patch).length) {
      await tx.update(products).set(patch).where(eq(products.id, id));
    }

    if ("dlc" in patch && (patch.dlc ?? null) !== (existing.dlc ?? null)) {
      await logActivity(tx, actor, { type: "dlc_update", entityType: "product", entityId: id, details: `DLC de « ${label} » mise à jour.` });
    }
    const locationChanged = (["locationId", "aisle", "rack", "height"] as const).some(
      (k) => k in patch && (patch[k] ?? null) !== (existing[k] ?? null),
    );
    if (locationChanged) {
      await logActivity(tx, actor, { type: "location_update", entityType: "product", entityId: id, details: `Emplacement de « ${label} » modifié.` });
    }
    const priceParts: string[] = [];
    if ("purchasePrice" in patch && (patch.purchasePrice ?? null) !== (existing.purchasePrice ?? null)) {
      priceParts.push(`PA ${existing.purchasePrice ?? "—"} → ${patch.purchasePrice ?? "—"}`);
    }
    if ("sellingPrice" in patch && (patch.sellingPrice ?? null) !== (existing.sellingPrice ?? null)) {
      priceParts.push(`PV ${existing.sellingPrice ?? "—"} → ${patch.sellingPrice ?? "—"}`);
    }
    if (priceParts.length) {
      await logActivity(tx, actor, { type: "price_update", entityType: "product", entityId: id, details: `« ${label} » : ${priceParts.join(", ")}.` });
      notify.emit({
        event: "price_change",
        roles: ["Patron", "Magasin"],
        title: "Changement de prix",
        body: `${label} : ${priceParts.join(", ")} (par ${actor.name}).`,
        link: `/?tab=products&product=${id}`,
      });
    }
    return getProduct(tx, id);
  });
}

export async function deleteProduct(db: Db, actor: Actor, id: string) {
  await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(products).where(eq(products.id, id));
    if (!existing) throw notFound("Produit introuvable.");
    await tx.delete(products).where(eq(products.id, id));
    await logActivity(tx, actor, {
      type: "product_deleted",
      entityType: "product",
      entityId: id,
      details: `Produit « ${existing.name.toUpperCase()} » supprimé (stock : ${existing.stock}).`,
    });
  });
}

/** Dernière commande (date de livraison si elle est livrée) et unités livrées par produit, archives comprises. */
export async function productStats(db: Executor): Promise<ProductStats> {
  const [orderRows, productRows] = await Promise.all([
    db.select({ items: orders.items, date: orders.date, deliveredAt: orders.deliveredAt, status: orders.status }).from(orders),
    db.select({ id: products.id, isPack: products.isPack, packQuantity: products.packQuantity }).from(products),
  ]);
  const packs = new Map(productRows.map((p) => [p.id, p]));
  const lastOrderDates: Record<string, string> = {};
  const deliveredUnits: Record<string, number> = {};
  for (const order of orderRows) {
    // Commande livrée : la date qui compte est celle de la livraison, pas celle de la saisie.
    const iso = (order.status === "Livré" ? order.deliveredAt ?? order.date : order.date).toISOString();
    for (const item of order.items) {
      if (!lastOrderDates[item.productId] || lastOrderDates[item.productId] < iso) lastOrderDates[item.productId] = iso;
      if (order.status === "Livré") {
        const p = packs.get(item.productId);
        const qty = item.deliveredQuantity ?? item.originalQuantity;
        deliveredUnits[item.productId] =
          (deliveredUnits[item.productId] ?? 0) +
          lineUnits({ originalQuantity: qty, orderAsUnits: item.orderAsUnits }, p ? { isPack: p.isPack, packQuantity: p.packQuantity ?? undefined } : null);
      }
    }
  }
  return { lastOrderDates, deliveredUnits };
}
