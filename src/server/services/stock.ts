import { asc, eq } from "drizzle-orm";
import type { StockMovementType } from "@/lib/types";
import type { Executor } from "../db";
import { productLots, products, stockMovements } from "../db/schema";
import { badRequest, notFound, type Actor } from "../http";
import type { NotificationBuffer } from "./notifications";
import { getSettings } from "./settings";

type ProductPatch = Partial<typeof products.$inferInsert>;
type ProductRow = typeof products.$inferSelect;
type LotRow = typeof productLots.$inferSelect;

/** DLC et emplacement d'un lot (champs absents = identiques au lot principal). */
export type LotPlace = {
  dlc?: string | null;
  locationId?: string | null;
  aisle?: string | null;
  rack?: number | null;
  height?: number | null;
};

/**
 * Lot visé par le mouvement :
 * - `lotId` : ce lot supplémentaire (ajout dedans, retrait en priorité dedans) ;
 * - `main` : le lot principal (stock du produit hors lots supplémentaires) ;
 * - `place` : entrée de stock rangée selon la DLC / l'emplacement (lot existant, nouveau lot ou lot principal).
 * Sans précision : une entrée va au lot principal, une sortie puise d'abord dans la DLC la plus proche.
 */
export type LotTarget = { lotId: string } | { main: true } | { place: LotPlace };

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
  lot?: LotTarget;
  /**
   * Le stock ne descend jamais sous 0. `error` (par défaut) refuse le mouvement ;
   * `clamp` sort ce qui reste (livraison, annulation de réception) et note le manque.
   */
  onShortage?: "error" | "clamp";
  /** Client concerné et photos justificatives (sorties rapides). */
  clientId?: string;
  attachments?: string[];
};

const roundStock = (n: number) => Math.round(n * 10000) / 10000;
const PLACE_KEYS = ["dlc", "locationId", "aisle", "rack", "height"] as const;

const sameValue = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
/** Une DLC « yyyy-mm-dd… » comparée au jour près. */
const dlcDay = (dlc?: string | null) => (dlc ? dlc.slice(0, 10) : null);

function placeOf(row: LotPlace): LotPlace {
  return { dlc: row.dlc ?? null, locationId: row.locationId ?? null, aisle: row.aisle ?? null, rack: row.rack ?? null, height: row.height ?? null };
}

/** La place complète du lot entrant : chaque champ absent reprend celui du lot principal. */
function resolvePlace(place: LotPlace, main: LotPlace): LotPlace {
  const out: LotPlace = {};
  for (const key of PLACE_KEYS) (out as Record<string, unknown>)[key] = place[key] !== undefined ? place[key] : main[key];
  // Autre lieu de stockage sans case précisée : la case du lot principal ne s'applique pas.
  if (place.locationId !== undefined && !sameValue(place.locationId, main.locationId)) {
    for (const key of ["aisle", "rack", "height"] as const) if (place[key] === undefined) out[key] = null;
  }
  return out;
}

function samePlace(a: LotPlace, b: LotPlace) {
  return (
    dlcDay(a.dlc) === dlcDay(b.dlc) &&
    sameValue(a.locationId, b.locationId) &&
    sameValue(a.aisle, b.aisle) &&
    sameValue(a.rack, b.rack) &&
    sameValue(a.height, b.height)
  );
}

/** Ordre de sortie : DLC la plus proche d'abord, sans DLC en dernier. */
const byDlc = (a?: string | null, b?: string | null) => (dlcDay(a) ?? "9999").localeCompare(dlcDay(b) ?? "9999");

export async function lotsOf(db: Executor, productId: string, lock = false) {
  const query = db.select().from(productLots).where(eq(productLots.productId, productId)).orderBy(asc(productLots.createdAt));
  return lock ? query.for("update") : query;
}

/**
 * Répartit la variation de stock entre le lot principal et les lots supplémentaires.
 * Renvoie les champs du produit à modifier (quand un lot devient le lot principal) et une note lisible.
 */
async function distributeLots(
  db: Executor,
  product: ProductRow,
  before: number,
  delta: number,
  target: LotTarget | undefined,
  extra: ProductPatch,
): Promise<{ patch: ProductPatch; note?: string }> {
  const lots = await lotsOf(db, product.id, true);
  const mainPlace = placeOf({ ...product, ...extra });
  let main = before - lots.reduce((n, l) => n + l.quantity, 0);
  const patch: ProductPatch = {};
  let note: string | undefined;
  const quantities = new Map(lots.map((l) => [l.id, l.quantity]));

  if (delta > 0) {
    if (target && "lotId" in target && quantities.has(target.lotId)) {
      quantities.set(target.lotId, quantities.get(target.lotId)! + delta);
    } else if (target && "place" in target) {
      const place = resolvePlace(target.place, mainPlace);
      const existing = lots.find((l) => samePlace(placeOf(l), place));
      if (samePlace(place, mainPlace)) {
        main += delta;
      } else if (main <= 0 && !existing) {
        // Lot principal vide : la marchandise reçue devient le lot principal.
        Object.assign(patch, place);
        main += delta;
      } else if (existing) {
        quantities.set(existing.id, existing.quantity + delta);
        note = "ajouté à un lot existant";
      } else {
        const [created] = await db
          .insert(productLots)
          .values({ productId: product.id, quantity: delta, ...place })
          .returning();
        lots.push(created);
        quantities.set(created.id, delta);
        note = "nouveau lot";
      }
    } else {
      main += delta;
    }
  } else if (delta < 0) {
    let remaining = -delta;
    const take = (available: number) => {
      const used = Math.min(Math.max(available, 0), remaining);
      remaining = roundStock(remaining - used);
      return used;
    };
    // Lot visé en premier, puis la DLC la plus proche.
    type Source = { kind: "main"; dlc?: string | null } | { kind: "lot"; lot: LotRow; dlc?: string | null };
    const sources: Source[] = [];
    const preferredLot = target && "lotId" in target ? lots.find((l) => l.id === target.lotId) : undefined;
    const mainFirst = !!target && "main" in target;
    if (preferredLot) sources.push({ kind: "lot", lot: preferredLot });
    if (mainFirst) sources.push({ kind: "main" });
    const rest: Source[] = [
      ...(mainFirst ? [] : [{ kind: "main" as const, dlc: mainPlace.dlc }]),
      ...lots.filter((l) => l !== preferredLot).map((lot) => ({ kind: "lot" as const, lot, dlc: lot.dlc })),
    ];
    // DLC la plus proche d'abord ; à DLC égale (ou sans DLC) : premier entré, premier sorti.
    // Le lot principal est le plus ancien ; les lots suivent leur ordre d'entrée (lotsOf trie par date).
    rest.sort((a, b) => byDlc(a.dlc, b.dlc) || (a.kind === b.kind ? 0 : a.kind === "main" ? -1 : 1));
    sources.push(...rest);
    for (const source of sources) {
      if (remaining <= 0) break;
      if (source.kind === "main") main -= take(main);
      else quantities.set(source.lot.id, roundStock(quantities.get(source.lot.id)! - take(quantities.get(source.lot.id)!)));
    }
    // Au-delà du stock connu : l'écart négatif reste sur le lot principal.
    main -= remaining;
  }

  // Écriture des lots modifiés, suppression des lots vides.
  const remainingLots: LotRow[] = [];
  for (const lot of lots) {
    const quantity = roundStock(quantities.get(lot.id) ?? lot.quantity);
    if (quantity <= 0) {
      await db.delete(productLots).where(eq(productLots.id, lot.id));
    } else {
      if (quantity !== lot.quantity) await db.update(productLots).set({ quantity }).where(eq(productLots.id, lot.id));
      remainingLots.push({ ...lot, quantity });
    }
  }

  // Lot principal épuisé : le lot à la DLC la plus proche prend sa place (DLC et emplacement du produit).
  remainingLots.sort((a, b) => byDlc(a.dlc, b.dlc));
  while (roundStock(main) <= 0 && remainingLots.length) {
    const next = remainingLots.shift()!;
    Object.assign(patch, placeOf(next));
    main += next.quantity;
    await db.delete(productLots).where(eq(productLots.id, next.id));
  }
  return { patch, note };
}

/**
 * Seul point d'entrée pour modifier un stock : verrouille la ligne produit,
 * applique la variation (répartie entre les lots), écrit le mouvement et
 * déclenche les alertes de seuil. Le stock peut devenir négatif : l'écart est conservé et visible.
 */
export async function applyStockChange(db: Executor, actor: Actor, notify: NotificationBuffer | null, change: StockChange) {
  const [product] = await db.select().from(products).where(eq(products.id, change.productId)).for("update");
  if (!product) throw notFound(`Produit introuvable (${change.productId}).`);

  const before = product.stock ?? 0;
  let after = roundStock(change.newStock !== undefined ? change.newStock : before + (change.delta ?? 0));
  let shortageNote: string | undefined;
  if (after < 0) {
    if (change.onShortage !== "clamp") {
      throw badRequest(`Stock insuffisant pour ${product.name.toUpperCase()} : ${Math.max(0, before)} disponible(s).`);
    }
    shortageNote = `stock insuffisant : ${roundStock(-after)} manquant(s)`;
    after = 0;
  }
  const { patch, note: lotNote } =
    after !== before ? await distributeLots(db, product, before, roundStock(after - before), change.lot, change.extra ?? {}) : { patch: {} };

  await db
    .update(products)
    .set({ ...(change.extra ?? {}), ...patch, stock: after })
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
      note: [change.note, lotNote, shortageNote].filter(Boolean).join(" – ") || undefined,
      clientId: change.clientId,
      attachments: change.attachments ?? [],
    });

    const { lowStockThreshold } = await getSettings(db);
    if (before < lowStockThreshold && after > before) {
      notify?.emit({
        event: "back_in_stock",
        roles: ["Patron", "Magasin"],
        title: "Retour en stock",
        body: `${product.name.trim().toUpperCase()} : ${after} en stock (avant : ${Math.max(0, before)}).`,
        link: `/?tab=products&product=${product.id}`,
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
