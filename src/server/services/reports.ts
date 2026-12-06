import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { getPriceHT, lineTotalTTC, lineUnits, round2 } from "@/lib/pricing";
import type { Executor } from "../db";
import { categories, clients, documents, locations, orders, products, receptions, suppliers } from "../db/schema";

export type ReportSummary = {
  from: string;
  to: string;
  sales: {
    invoices: number;
    creditNotes: number;
    totalHT: number;
    totalTTC: number;
    costHT: number;
    marginHT: number;
    marginRate: number | null;
    byMonth: { month: string; totalHT: number }[];
    byClient: { clientId: string; clientName: string; documents: number; totalHT: number }[];
    byProduct: { productId: string; name: string; units: number; totalHT: number; costHT: number; marginHT: number }[];
    /** Ventes regroupées par fournisseur principal du produit. */
    bySupplier: { supplierId: string; name: string; products: number; units: number; totalHT: number; marginHT: number }[];
  };
  deliveries: { delivered: number; partial: number; valueTTC: number };
  purchases: {
    totalHT: number;
    /** Achats de la période précédente de même durée (comparaison). */
    previousTotalHT: number;
    bySupplier: {
      supplierId: string;
      name: string;
      receptions: number;
      totalHT: number;
      previousTotalHT: number;
      /** Surcoût dû aux hausses de prix sur la période (quantités de la période × écart de prix). */
      priceImpactHT: number;
      products: PurchasedProduct[];
    }[];
    /** Articles dont le prix d'achat a changé par rapport au dernier achat avant la période. */
    priceChanges: PurchasedProduct[];
  };
  stock: {
    valueHT: number;
    products: number;
    outOfStock: number;
    /** 50 meilleures rotations de la période. */
    topRotation: { productId: string; name: string; deliveredUnits: number; stockUnits: number; daysOfStock: number | null }[];
    /** Produits en stock sans aucune sortie sur la période, les plus coûteux d'abord (200 au plus). */
    dormant: { productId: string; name: string; stockUnits: number; valueHT: number }[];
    dormantCount: number;
    dormantValueHT: number;
    /** Détail de la valeur du stock : chaque produit en stock (hors stand-by), à date. */
    valuation: StockValuationLine[];
    /** Valeur du stock au prix de vente HT (ce que rapporterait sa vente). */
    saleValueHT: number;
    /** Produits en stock sans prix d'achat : leur valeur est comptée à 0. */
    missingPurchasePrice: number;
  };
};

export type StockValuationLine = {
  productId: string;
  name: string;
  supplierId: string;
  supplierName: string;
  categoryName: string;
  locationName: string;
  /** Stock tel que saisi (packs pour un produit en pack). */
  stock: number;
  isPack: boolean;
  /** Stock converti en unités. */
  stockUnits: number;
  purchasePrice: number | null;
  valueHT: number;
  saleValueHT: number;
};

export type PurchasedProduct = {
  productId: string;
  name: string;
  supplierId: string;
  supplierName: string;
  /** Unités achetées sur la période. */
  units: number;
  totalHT: number;
  /** Prix d'achat unitaire moyen sur la période. */
  avgPrice: number;
  firstPrice: number;
  lastPrice: number;
  /** Dernier prix payé avant la période (null si jamais acheté avant). */
  previousPrice: number | null;
  /** Variation du prix moyen de la période par rapport au prix de référence, en %. */
  changePct: number | null;
  /** Surcoût (ou économie si négatif) dû au changement de prix. */
  priceImpactHT: number;
  /** Prix de vente et marge actuels, pour voir si la hausse a été répercutée. */
  sellingPrice: number | null;
  margin: number | null;
};

const receptionDate = sql<Date>`coalesce(${receptions.validatedAt}, ${receptions.date})`;
const deliveryDate = sql<Date>`coalesce(${orders.deliveredAt}, ${orders.date})`;
const dateOf = (r: { validatedAt: Date | null; date: Date }) => r.validatedAt ?? r.date;

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export async function buildReport(db: Executor, from: Date, to: Date): Promise<ReportSummary> {
  const [docRows, productRows, clientRows, supplierRows, receptionRows, orderRows, categoryRows, locationRows] = await Promise.all([
    db
      .select()
      .from(documents)
      .where(and(eq(documents.status, "Finalisé"), inArray(documents.type, ["Facture", "Avoir"]), gte(documents.date, from), lte(documents.date, to))),
    db.select().from(products),
    db.select({ id: clients.id, name: clients.name }).from(clients),
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers),
    // Réceptions validées jusqu'à la fin de la période : la période elle-même et l'historique des prix.
    db.select().from(receptions).where(and(eq(receptions.status, "Validé"), lte(receptionDate, to))),
    // Une commande compte à sa date de livraison.
    db
      .select()
      .from(orders)
      .where(and(eq(orders.status, "Livré"), gte(deliveryDate, from), lte(deliveryDate, to))),
    db.select({ id: categories.id, name: categories.name }).from(categories),
    db.select({ id: locations.id, name: locations.name }).from(locations),
  ]);

  const productById = new Map(productRows.map((p) => [p.id, p]));
  const clientName = new Map(clientRows.map((c) => [c.id, c.name]));

  // ---- Ventes (factures - avoirs)
  let totalHT = 0;
  let totalTTC = 0;
  let costHT = 0;
  const byMonth = new Map<string, number>();
  const byClient = new Map<string, { documents: number; totalHT: number; name: string }>();
  const byProduct = new Map<string, { name: string; units: number; totalHT: number; costHT: number }>();
  for (const doc of docRows) {
    const sign = doc.type === "Avoir" ? -1 : 1;
    totalHT += sign * doc.totals.totalHT;
    totalTTC += sign * doc.totals.totalTTC;
    byMonth.set(monthKey(doc.date), (byMonth.get(monthKey(doc.date)) ?? 0) + sign * doc.totals.totalHT);
    const cid = doc.clientId ?? "—";
    const c = byClient.get(cid) ?? { documents: 0, totalHT: 0, name: doc.clientSnapshot?.name ?? clientName.get(cid) ?? "Client inconnu" };
    c.documents += 1;
    c.totalHT += sign * doc.totals.totalHT;
    byClient.set(cid, c);
    for (const item of doc.items) {
      const product = productById.get(item.productId);
      const lineHT = getPriceHT(lineTotalTTC(item), item.tva);
      const units = item.isPricePerKg && item.actualWeight ? item.actualWeight : lineUnits(item);
      const lineCost = (product?.purchasePrice ?? 0) * units;
      costHT += sign * lineCost;
      const p = byProduct.get(item.productId) ?? { name: item.productName, units: 0, totalHT: 0, costHT: 0 };
      p.units += sign * units;
      p.totalHT += sign * lineHT;
      p.costHT += sign * lineCost;
      byProduct.set(item.productId, p);
    }
  }

  // ---- Achats (réceptions validées) et évolution des prix d'achat
  const supplierName = new Map(supplierRows.map((s) => [s.id, s.name]));
  const previousFrom = new Date(from.getTime() - (to.getTime() - from.getTime()));
  type Purchase = { productId: string; supplierId: string; units: number; price: number; value: number; at: Date };
  const purchases: Purchase[] = [];
  const receptionSuppliers = new Map<string, Set<string>>();
  for (const reception of [...receptionRows].sort((a, b) => dateOf(a).getTime() - dateOf(b).getTime())) {
    const at = dateOf(reception);
    for (const item of reception.items) {
      const product = productById.get(item.productId);
      const units = (item.receivedQuantity ?? item.quantity) * (product?.isPack ? product.packQuantity ?? 1 : 1);
      const price = item.purchasePrice ?? product?.purchasePrice ?? 0;
      const supplierId = product?.supplierId ?? "—";
      purchases.push({ productId: item.productId, supplierId, units, price, value: units * price, at });
      if (at >= from) receptionSuppliers.set(supplierId, (receptionSuppliers.get(supplierId) ?? new Set()).add(reception.id));
    }
  }
  const inPeriod = purchases.filter((p) => p.at >= from);
  const inPrevious = purchases.filter((p) => p.at >= previousFrom && p.at < from);
  /** Dernier prix payé avant la période, par produit (les achats sont triés par date). */
  const priceBefore = new Map<string, number>();
  for (const p of purchases) if (p.at < from && p.price > 0) priceBefore.set(p.productId, p.price);

  const purchasedProducts = new Map<string, PurchasedProduct & { pricedUnits: number }>();
  for (const p of inPeriod) {
    const product = productById.get(p.productId);
    const entry = purchasedProducts.get(p.productId) ?? {
      productId: p.productId,
      name: (product?.name ?? "Produit supprimé").trim(),
      supplierId: p.supplierId,
      supplierName: supplierName.get(p.supplierId) ?? "Sans fournisseur",
      units: 0,
      totalHT: 0,
      avgPrice: 0,
      firstPrice: p.price,
      lastPrice: p.price,
      previousPrice: priceBefore.get(p.productId) ?? null,
      changePct: null,
      priceImpactHT: 0,
      sellingPrice: product?.sellingPrice ?? null,
      margin: product?.margin ?? null,
      pricedUnits: 0,
    };
    entry.units += p.units;
    entry.totalHT += p.value;
    if (p.price > 0) {
      entry.pricedUnits += p.units;
      entry.lastPrice = p.price;
    }
    purchasedProducts.set(p.productId, entry);
  }
  const productList: PurchasedProduct[] = [];
  for (const { pricedUnits, ...entry } of purchasedProducts.values()) {
    entry.avgPrice = pricedUnits > 0 ? entry.totalHT / pricedUnits : 0;
    // Jamais acheté avant la période : on compare au premier prix payé sur la période.
    const reference = entry.previousPrice ?? (entry.firstPrice !== entry.lastPrice ? entry.firstPrice : null);
    if (reference && reference > 0 && entry.avgPrice > 0) {
      entry.changePct = round2(((entry.avgPrice - reference) / reference) * 100);
      entry.priceImpactHT = round2(pricedUnits * (entry.avgPrice - reference));
    }
    entry.units = round2(entry.units);
    entry.totalHT = round2(entry.totalHT);
    entry.avgPrice = Math.round(entry.avgPrice * 1000) / 1000;
    productList.push(entry);
  }

  const bySupplier = new Map<string, { totalHT: number; previousTotalHT: number; priceImpactHT: number; products: PurchasedProduct[] }>();
  const supplierEntry = (id: string) => {
    const entry = bySupplier.get(id) ?? { totalHT: 0, previousTotalHT: 0, priceImpactHT: 0, products: [] };
    bySupplier.set(id, entry);
    return entry;
  };
  for (const p of productList) {
    const entry = supplierEntry(p.supplierId);
    entry.totalHT += p.totalHT;
    entry.priceImpactHT += p.priceImpactHT;
    entry.products.push(p);
  }
  for (const p of inPrevious) supplierEntry(p.supplierId).previousTotalHT += p.value;
  const purchasesHT = productList.reduce((n, p) => n + p.totalHT, 0);
  const previousPurchasesHT = inPrevious.reduce((n, p) => n + p.value, 0);

  // ---- Livraisons
  let deliveredValue = 0;
  const deliveredUnits = new Map<string, number>();
  for (const order of orderRows) {
    for (const item of order.items) {
      const product = productById.get(item.productId);
      const qty = item.deliveredQuantity ?? item.originalQuantity;
      deliveredValue += lineTotalTTC({ ...item, originalQuantity: qty }, product);
      const units = lineUnits({ originalQuantity: qty, orderAsUnits: item.orderAsUnits }, product);
      deliveredUnits.set(item.productId, (deliveredUnits.get(item.productId) ?? 0) + units);
    }
  }

  // ---- Stock
  const days = Math.max(1, (to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));
  let stockValue = 0;
  let outOfStock = 0;
  const rotation: ReportSummary["stock"]["topRotation"] = [];
  const dormant: ReportSummary["stock"]["dormant"] = [];
  const categoryName = new Map(categoryRows.map((c) => [c.id, c.name]));
  const locationName = new Map(locationRows.map((l) => [l.id, l.name]));
  const valuation: StockValuationLine[] = [];
  let saleValue = 0;
  let missingPurchasePrice = 0;
  for (const p of productRows) {
    if (p.isStandby) continue;
    // Arrondi : les sorties à l'unité d'un produit en pack laissent des fractions de pack (536,9999…).
    const stockUnits = round2(Math.max(0, p.stock) * (p.isPack ? p.packQuantity ?? 1 : 1));
    stockValue += stockUnits * (p.purchasePrice ?? 0);
    if (p.stock <= 0) outOfStock += 1;
    if (stockUnits > 0) {
      const lineSale = stockUnits * getPriceHT(p.sellingPrice, p.tva);
      saleValue += lineSale;
      if (!p.purchasePrice) missingPurchasePrice += 1;
      valuation.push({
        productId: p.id,
        name: p.name.trim(),
        supplierId: p.supplierId ?? "—",
        supplierName: (p.supplierId && supplierName.get(p.supplierId)) || "Sans fournisseur",
        categoryName: (p.categoryId && categoryName.get(p.categoryId)) || "Sans catégorie",
        locationName: (p.locationId && locationName.get(p.locationId)) || "Non classé",
        stock: round2(p.stock),
        isPack: p.isPack,
        stockUnits,
        purchasePrice: p.purchasePrice ?? null,
        valueHT: round2(stockUnits * (p.purchasePrice ?? 0)),
        saleValueHT: round2(lineSale),
      });
    }
    const delivered = deliveredUnits.get(p.id) ?? 0;
    if (delivered === 0) {
      if (stockUnits > 0) dormant.push({ productId: p.id, name: p.name.trim(), stockUnits, valueHT: round2(stockUnits * (p.purchasePrice ?? 0)) });
      continue;
    }
    rotation.push({
      productId: p.id,
      name: p.name,
      deliveredUnits: delivered,
      stockUnits,
      daysOfStock: delivered > 0 ? Math.round(stockUnits / (delivered / days)) : null,
    });
  }
  rotation.sort((a, b) => b.deliveredUnits - a.deliveredUnits);
  dormant.sort((a, b) => b.valueHT - a.valueHT);

  // ---- Ventes par fournisseur
  const salesBySupplier = new Map<string, { products: number; units: number; totalHT: number; marginHT: number }>();
  for (const [productId, v] of byProduct) {
    const sid = productById.get(productId)?.supplierId ?? "—";
    const entry = salesBySupplier.get(sid) ?? { products: 0, units: 0, totalHT: 0, marginHT: 0 };
    entry.products += 1;
    entry.units += v.units;
    entry.totalHT += v.totalHT;
    entry.marginHT += v.totalHT - v.costHT;
    salesBySupplier.set(sid, entry);
  }

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    sales: {
      invoices: docRows.filter((d) => d.type === "Facture").length,
      creditNotes: docRows.filter((d) => d.type === "Avoir").length,
      totalHT: round2(totalHT),
      totalTTC: round2(totalTTC),
      costHT: round2(costHT),
      marginHT: round2(totalHT - costHT),
      marginRate: totalHT > 0 ? round2(((totalHT - costHT) / totalHT) * 100) : null,
      byMonth: [...byMonth.entries()].sort().map(([month, v]) => ({ month, totalHT: round2(v) })),
      byClient: [...byClient.entries()]
        .map(([clientId, v]) => ({ clientId, clientName: v.name, documents: v.documents, totalHT: round2(v.totalHT) }))
        .sort((a, b) => b.totalHT - a.totalHT),
      byProduct: [...byProduct.entries()]
        .map(([productId, v]) => ({
          productId,
          name: v.name,
          units: round2(v.units),
          totalHT: round2(v.totalHT),
          costHT: round2(v.costHT),
          marginHT: round2(v.totalHT - v.costHT),
        }))
        .sort((a, b) => b.totalHT - a.totalHT),
      bySupplier: [...salesBySupplier.entries()]
        .map(([supplierId, v]) => ({
          supplierId,
          name: supplierName.get(supplierId) ?? "Sans fournisseur",
          products: v.products,
          units: round2(v.units),
          totalHT: round2(v.totalHT),
          marginHT: round2(v.marginHT),
        }))
        .sort((a, b) => b.totalHT - a.totalHT),
    },
    deliveries: { delivered: orderRows.length, partial: orderRows.filter((o) => o.isPartial).length, valueTTC: round2(deliveredValue) },
    purchases: {
      totalHT: round2(purchasesHT),
      previousTotalHT: round2(previousPurchasesHT),
      bySupplier: [...bySupplier.entries()]
        .map(([supplierId, v]) => ({
          supplierId,
          name: supplierName.get(supplierId) ?? "Sans fournisseur",
          receptions: receptionSuppliers.get(supplierId)?.size ?? 0,
          totalHT: round2(v.totalHT),
          previousTotalHT: round2(v.previousTotalHT),
          priceImpactHT: round2(v.priceImpactHT),
          products: v.products.sort((a, b) => b.totalHT - a.totalHT),
        }))
        .sort((a, b) => b.totalHT - a.totalHT),
      priceChanges: productList.filter((p) => p.changePct !== null && p.changePct !== 0).sort((a, b) => b.priceImpactHT - a.priceImpactHT),
    },
    stock: {
      valueHT: round2(stockValue),
      products: productRows.length,
      outOfStock,
      topRotation: rotation.slice(0, 50),
      dormant: dormant.slice(0, 200),
      dormantCount: dormant.length,
      dormantValueHT: round2(dormant.reduce((n, d) => n + d.valueHT, 0)),
      valuation: valuation.sort((a, b) => b.valueHT - a.valueHT),
      saleValueHT: round2(saleValue),
      missingPurchasePrice,
    },
  };
}
