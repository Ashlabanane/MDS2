import type { Client, DocumentTotals, Product, Tva } from "./types";

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

export function tvaRate(tva?: Tva | string | null): number {
  const rate = parseFloat(tva ?? "0");
  return isNaN(rate) || rate < 0 ? 0 : rate;
}

export function getPriceHT(priceTTC?: number | null, tva?: Tva | string | null): number {
  if (priceTTC === undefined || priceTTC === null || isNaN(priceTTC)) return 0;
  return priceTTC / (1 + tvaRate(tva) / 100);
}

export function getPriceTTC(priceHT: number, tva?: Tva | string | null): number {
  return priceHT * (1 + tvaRate(tva) / 100);
}

/** Marge sur prix de vente HT, en %. NaN si non calculable. */
export function calculateMargin(sellingPriceTTC?: number | null, purchasePriceHT?: number | null, tva?: Tva | string | null): number {
  if (sellingPriceTTC == null || purchasePriceHT == null || !sellingPriceTTC) return NaN;
  const sellingPriceHT = getPriceHT(sellingPriceTTC, tva);
  if (sellingPriceHT === 0) return NaN;
  return ((sellingPriceHT - purchasePriceHT) / sellingPriceHT) * 100;
}

/** Prix de vente TTC permettant d'obtenir une marge donnée. */
export function sellingPriceForMargin(purchasePriceHT: number, marginPercent: number, tva?: Tva | string | null): number {
  if (marginPercent >= 100) return NaN;
  return getPriceTTC(purchasePriceHT / (1 - marginPercent / 100), tva);
}

type PackInfo = { isPack?: boolean | null; packQuantity?: number | null; isPricePerKg?: boolean | null };

export type PricedLine = {
  originalQuantity: number;
  sellingPrice?: number; // TTC par unité (ou par kg)
  orderAsUnits?: boolean;
  actualWeight?: number;
  packQuantity?: number;
  isPricePerKg?: boolean;
};

/** Nombre d'unités facturables d'une ligne (pack × quantité si commandé en packs). */
export function lineUnits(line: PricedLine, product?: PackInfo | null): number {
  const isPack = line.packQuantity ? line.packQuantity > 1 : !!product?.isPack;
  const packQty = line.packQuantity ?? product?.packQuantity ?? 1;
  return isPack && !line.orderAsUnits ? line.originalQuantity * packQty : line.originalQuantity;
}

export function lineTotalTTC(line: PricedLine, product?: PackInfo | null): number {
  const price = line.sellingPrice ?? 0;
  const perKg = line.isPricePerKg ?? product?.isPricePerKg;
  if (perKg && line.actualWeight) return price * line.actualWeight;
  return price * lineUnits(line, product);
}

export function computeTotals(lines: { totalTTC: number; tva?: Tva | string | null }[]): DocumentTotals {
  let totalHT = 0;
  let totalTTC = 0;
  const taxes: Record<string, number> = {};
  for (const line of lines) {
    const ht = getPriceHT(line.totalTTC, line.tva);
    totalTTC += line.totalTTC;
    totalHT += ht;
    const key = String(line.tva ?? "0");
    taxes[key] = (taxes[key] ?? 0) + (line.totalTTC - ht);
  }
  for (const key of Object.keys(taxes)) taxes[key] = round2(taxes[key]);
  return { totalHT: round2(totalHT), totalTTC: round2(totalTTC), taxes };
}

/**
 * Prix unitaire TTC appliqué à un client.
 * Les prix personnalisés des produits en pack sont stockés au prix du pack.
 */
export function clientUnitPrice(product: Product, client?: Pick<Client, "customPrices"> | null): number {
  const custom = client?.customPrices?.[product.id];
  if (custom === undefined || custom === null) return product.sellingPrice ?? 0;
  if (product.isPack && !product.isPricePerKg && product.packQuantity && product.packQuantity > 0) {
    return custom / product.packQuantity;
  }
  return custom;
}

/** Prix affiché au client pour une unité de vente (le pack entier pour un produit en pack). */
export function clientSalePrice(product: Product, client?: Pick<Client, "customPrices"> | null): number {
  const unit = clientUnitPrice(product, client);
  return product.isPack && product.packQuantity ? unit * product.packQuantity : unit;
}

export const formatEuro = (n: number, digits = 2) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(
    isFinite(n) ? n : 0,
  );
