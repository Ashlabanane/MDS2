import type { Location, OrderItem, Product } from "./types";

export type PalletLine = {
  item: OrderItem;
  product: Product;
  /** Quantité de la ligne (packs ou unités, comme la commande) placée sur cette palette. */
  quantity: number;
  /** Quantité totale de la ligne, toutes palettes confondues. */
  lineQuantity: number;
  /** Poids placé sur cette palette (g). */
  weight: number;
};

export type Pallet = {
  name: string;
  lines: PalletLine[];
  /** Taux de remplissage en volume (1 = palette pleine). */
  volume: number;
  /** Poids total (g). */
  weight: number;
  /** Groupes d'emplacements présents : seuls des produits de groupes communs voyagent ensemble. */
  groups: string[];
};

export type PalletPlan = {
  pallets: Pallet[];
  /** Lignes sans poids ou sans quantité par palette : à compléter pour les placer. */
  unplaced: { item: OrderItem; product?: Product; missing: ("poids" | "qté/palette")[] }[];
};

const EPSILON = 1e-9;

/** Quantité à préparer : la quantité livrée si elle a été saisie. */
export const lineQuantity = (item: OrderItem) => item.deliveredQuantity ?? item.originalQuantity;

/**
 * Répartit une commande sur des palettes :
 * - volume : `itemsPerPallet` cartons (ou articles) remplissent une palette ;
 * - poids : `maxWeightKg` au plus par palette ;
 * - restrictions : les produits de groupes d'emplacements différents (Frigo, Mezzanine…) ne partagent pas une palette ;
 * - ordre de chargement : les plus lourds d'abord, les fragiles en dernier.
 */
export function planPallets(items: OrderItem[], products: Product[], locations: Location[], maxWeightKg = 700): PalletPlan {
  const byId = new Map(products.map((p) => [p.id, p]));
  const groupsOf = new Map(locations.map((l) => [l.id, l.groups ?? []]));
  const maxWeight = maxWeightKg * 1000;

  type Placeable = { item: OrderItem; product: Product; unitVolume: number; unitWeight: number; groups: string[]; quantity: number };
  const placeable: Placeable[] = [];
  const unplaced: PalletPlan["unplaced"] = [];

  for (const item of items) {
    const quantity = lineQuantity(item);
    if (quantity <= 0) continue;
    const product = byId.get(item.productId);
    const missing: ("poids" | "qté/palette")[] = [];
    if (!product?.weight || product.weight <= 0) missing.push("poids");
    if (!product?.itemsPerPallet || product.itemsPerPallet <= 0) missing.push("qté/palette");
    if (!product || missing.length) {
      unplaced.push({ item, product, missing });
      continue;
    }
    const pack = product.isPack ? product.packQuantity || 1 : 1;
    // Commande à l'unité d'un produit en pack : une unité n'occupe qu'une fraction de carton.
    const perCarton = product.isPack && item.orderAsUnits ? pack : 1;
    placeable.push({
      item,
      product,
      unitVolume: 1 / (product.itemsPerPallet! * perCarton),
      unitWeight: product.isPack && !item.orderAsUnits ? product.weight! * pack : product.weight!,
      groups: product.locationId ? groupsOf.get(product.locationId) ?? [] : [],
      quantity,
    });
  }

  // Groupe par groupe, les plus lourds d'abord, les fragiles en dernier.
  placeable.sort(
    (a, b) =>
      (a.groups[0] ?? "~").localeCompare(b.groups[0] ?? "~") ||
      Number(!!a.product.fragile) - Number(!!b.product.fragile) ||
      b.unitWeight - a.unitWeight,
  );

  const pallets: Pallet[] = [];
  const compatible = (pallet: Pallet, groups: string[]) =>
    pallet.groups.length === 0 || groups.length === 0 || pallet.groups.some((g) => groups.includes(g));
  const fitIn = (pallet: Pallet, p: Placeable, wanted: number) => {
    const byVolume = Math.floor((1 - pallet.volume + EPSILON) / p.unitVolume);
    const byWeight = p.unitWeight > 0 ? Math.floor((maxWeight - pallet.weight + EPSILON) / p.unitWeight) : Infinity;
    return Math.max(0, Math.min(wanted, byVolume, byWeight));
  };
  const place = (pallet: Pallet, p: Placeable, quantity: number) => {
    const existing = pallet.lines.find((l) => l.item === p.item);
    if (existing) {
      existing.quantity += quantity;
      existing.weight += quantity * p.unitWeight;
    } else {
      pallet.lines.push({ item: p.item, product: p.product, quantity, lineQuantity: p.quantity, weight: quantity * p.unitWeight });
    }
    pallet.volume += quantity * p.unitVolume;
    pallet.weight += quantity * p.unitWeight;
    pallet.groups = [...new Set([...pallet.groups, ...p.groups])];
  };

  for (const p of placeable) {
    let remaining = p.quantity;
    for (const pallet of pallets) {
      if (remaining <= 0) break;
      if (!compatible(pallet, p.groups)) continue;
      const qty = fitIn(pallet, p, remaining);
      if (qty > 0) {
        place(pallet, p, qty);
        remaining -= qty;
      }
    }
    while (remaining > 0) {
      const pallet: Pallet = { name: `Palette ${pallets.length + 1}`, lines: [], volume: 0, weight: 0, groups: [] };
      pallets.push(pallet);
      // Un colis plus lourd ou plus gros qu'une palette en occupe quand même une.
      const qty = Math.min(remaining, Math.max(1, fitIn(pallet, p, remaining)));
      place(pallet, p, qty);
      remaining -= qty;
    }
  }

  // Ordre de chargement sur chaque palette : lourds en bas, fragiles au-dessus.
  for (const pallet of pallets) {
    pallet.lines.sort((a, b) => Number(!!a.product.fragile) - Number(!!b.product.fragile) || b.weight / b.quantity - a.weight / a.quantity);
  }
  return { pallets, unplaced };
}
