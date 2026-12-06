import type { Location, Product } from "./types";

/** Un lot tel qu'affiché : le lot principal (stock hors lots) ou un lot supplémentaire. */
export type LotView = {
  key: string;
  /** Absent pour le lot principal. */
  lotId?: string;
  main: boolean;
  quantity: number;
  dlc?: string;
  locationId?: string;
  aisle?: string;
  rack?: number;
  height?: number;
  note?: string;
};

const round = (n: number) => Math.round(n * 10000) / 10000;

/** Case de rangement « A201 » (allée, rack, hauteur sur 2 chiffres). */
export const placeCode = (p: { aisle?: string; rack?: number; height?: number }) =>
  p.aisle || p.rack || p.height ? `${p.aisle ?? ""}${p.rack ?? ""}${p.height ? String(p.height).padStart(2, "0") : ""}` : "";

/** Lot principal + lots supplémentaires, DLC la plus proche d'abord. */
export function lotViews(product: Product): LotView[] {
  const lots = product.lots ?? [];
  const main: LotView = {
    key: "main",
    main: true,
    quantity: round(product.stock - lots.reduce((n, l) => n + l.quantity, 0)),
    dlc: product.dlc,
    locationId: product.locationId,
    aisle: product.aisle,
    rack: product.rack,
    height: product.height,
  };
  const extra: LotView[] = lots.map((l) => ({ ...l, key: l.id, lotId: l.id, main: false }));
  return [main, ...extra].sort((a, b) => (a.dlc ?? "9999").localeCompare(b.dlc ?? "9999") || Number(b.main) - Number(a.main));
}

/** DLC la plus proche parmi les lots qui ont du stock (celle qui sortira en premier). */
export function nearestDlc(product: Product): string | undefined {
  if (!product.lots?.length) return product.dlc;
  return lotViews(product)
    .filter((l) => l.quantity > 0 && l.dlc)
    .map((l) => l.dlc!)
    .sort()[0];
}

/** « 12 · DLC 03/01/2027 · CHAMBRE 2 A201 » pour un lot. */
export function lotLabel(lot: LotView, locations: Location[]) {
  const where = [locations.find((l) => l.id === lot.locationId)?.name, placeCode(lot)].filter(Boolean).join(" ");
  return [lot.dlc ? `DLC ${new Date(lot.dlc).toLocaleDateString("fr-FR")}` : "sans DLC", where].filter(Boolean).join(" · ");
}
