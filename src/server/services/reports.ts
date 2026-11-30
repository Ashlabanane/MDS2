import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { getPriceHT, lineTotalTTC, lineUnits, round2 } from "@/lib/pricing";
import type { Executor } from "../db";
import { clients, documents, orders, products, receptions, suppliers } from "../db/schema";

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
  };
  deliveries: { delivered: number; partial: number; valueTTC: number };
  purchases: { totalHT: number; bySupplier: { supplierId: string; name: string; receptions: number; totalHT: number }[] };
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
  };
};

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export async function buildReport(db: Executor, from: Date, to: Date): Promise<ReportSummary> {
  const [docRows, productRows, clientRows, supplierRows, receptionRows, orderRows] = await Promise.all([
    db
      .select()
      .from(documents)
      .where(and(eq(documents.status, "Finalisé"), inArray(documents.type, ["Facture", "Avoir"]), gte(documents.date, from), lte(documents.date, to))),
    db.select().from(products),
    db.select({ id: clients.id, name: clients.name }).from(clients),
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers),
    db.select().from(receptions).where(and(eq(receptions.status, "Validé"), gte(receptions.date, from), lte(receptions.date, to))),
    db
      .select()
      .from(orders)
      .where(and(eq(orders.status, "Livré"), gte(orders.date, from), lte(orders.date, to))),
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

  // ---- Achats (réceptions validées)
  const bySupplier = new Map<string, { receptions: number; totalHT: number }>();
  let purchasesHT = 0;
  for (const reception of receptionRows) {
    const touched = new Set<string>();
    for (const item of reception.items) {
      const product = productById.get(item.productId);
      const received = item.receivedQuantity ?? item.quantity;
      const unitsPerStock = product?.isPack ? product.packQuantity ?? 1 : 1;
      const value = received * unitsPerStock * (item.purchasePrice ?? product?.purchasePrice ?? 0);
      const sid = product?.supplierId ?? "—";
      const s = bySupplier.get(sid) ?? { receptions: 0, totalHT: 0 };
      s.totalHT += value;
      if (!touched.has(sid)) {
        s.receptions += 1;
        touched.add(sid);
      }
      bySupplier.set(sid, s);
      purchasesHT += value;
    }
  }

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
  for (const p of productRows) {
    if (p.isStandby) continue;
    const stockUnits = Math.max(0, p.stock) * (p.isPack ? p.packQuantity ?? 1 : 1);
    stockValue += stockUnits * (p.purchasePrice ?? 0);
    if (p.stock <= 0) outOfStock += 1;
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

  const supplierName = new Map(supplierRows.map((s) => [s.id, s.name]));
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
    },
    deliveries: { delivered: orderRows.length, partial: orderRows.filter((o) => o.isPartial).length, valueTTC: round2(deliveredValue) },
    purchases: {
      totalHT: round2(purchasesHT),
      bySupplier: [...bySupplier.entries()]
        .map(([supplierId, v]) => ({ supplierId, name: supplierName.get(supplierId) ?? "Sans fournisseur", receptions: v.receptions, totalHT: round2(v.totalHT) }))
        .sort((a, b) => b.totalHT - a.totalHT),
    },
    stock: {
      valueHT: round2(stockValue),
      products: productRows.length,
      outOfStock,
      topRotation: rotation.slice(0, 50),
      dormant: dormant.slice(0, 200),
      dormantCount: dormant.length,
      dormantValueHT: round2(dormant.reduce((n, d) => n + d.valueHT, 0)),
    },
  };
}
