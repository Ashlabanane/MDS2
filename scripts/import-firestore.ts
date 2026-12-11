try { process.loadEnvFile?.(); } catch { /* pas de fichier .env */ }
/**
 * Import des données Firestore (ancien site) vers la nouvelle base (PostgreSQL ou PGlite).
 *
 *   npm run import:firestore              (cible : DATABASE_URL, sinon ./data/pglite ; ajoute seulement ce qui manque)
 *   npm run import:firestore -- --dry     (lecture seule, affiche les volumes)
 *   npm run import:firestore -- --merge
 *     (fusion : met à jour les fiches déjà présentes avec la version Firestore – stock, prix, statuts… –
 *      ajoute les nouvelles et garde ce qui n'existe que dans la cible. Les factures finalisées, les
 *      comptes et les paramètres ne sont pas modifiés. Chaque écart de stock laisse un mouvement.)
 *   npm run import:firestore -- --replace
 *     (remise à niveau : vide d'abord les données métier de la cible – catalogue, stock, commandes,
 *      réceptions, clients, factures, historique – puis réimporte tout ; comptes, mots de passe et
 *      paramètres sont conservés.)
 *
 * Tout se fait dans une transaction : en cas d'erreur, la cible ne change pas.
 * Nécessite les variables FIREBASE_API_KEY et FIREBASE_PROJECT_ID (voir .env.example).
 * Les identifiants sont conservés : les liens entre commandes, produits et clients restent valides.
 * Les catégories, stockées par nom dans Firestore, sont converties en identifiants.
 * Les photos en base64 sont transférées dans la table images (une photo inchangée n'est pas renvoyée).
 */
import { createHash } from "node:crypto";
import { initializeApp } from "firebase/app";
import { collection, getDocs, getFirestore } from "firebase/firestore";
import { getTableName, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { openDatabase } from "../src/server/db";
import * as t from "../src/server/db/schema";
import { normalizeProCode } from "../src/server/services/clients";
import { storeDataUrlImage } from "../src/server/services/images";
import { calculateMargin } from "../src/lib/pricing";

type Raw = Record<string, any>;

const dry = process.argv.includes("--dry");
const replace = process.argv.includes("--replace");
const merge = process.argv.includes("--merge");
if (replace && merge) {
  console.error("Choisissez --merge ou --replace, pas les deux.");
  process.exit(1);
}

/** Tables métier vidées par --replace (users, settings, secrets et push_subscriptions sont gardés). */
const BUSINESS_TABLES = [
  t.categories,
  t.locations,
  t.suppliers,
  t.rayons,
  t.clients,
  t.productLots,
  t.products,
  t.images,
  t.orders,
  t.receptions,
  t.stockAlerts,
  t.stockMovements,
  t.activityLog,
  t.documents,
  t.documentSequences,
  t.notifications,
];
const apiKey = process.env.FIREBASE_API_KEY;
const projectId = process.env.FIREBASE_PROJECT_ID;
if (!apiKey || !projectId) {
  console.error("FIREBASE_API_KEY et FIREBASE_PROJECT_ID sont requis.");
  process.exit(1);
}

const firestore = getFirestore(initializeApp({ apiKey, projectId, authDomain: `${projectId}.firebaseapp.com` }));

async function read(name: string): Promise<Raw[]> {
  const snap = await getDocs(collection(firestore, name));
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  console.log(`  ${name.padEnd(12)} ${rows.length}`);
  return rows;
}

const date = (v: unknown) => (v ? new Date(v as string) : null);
const num = (v: unknown) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? null : Number(v));
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const clean = <T extends Raw>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
const tva = (v: unknown) => (["5.5", "10", "20"].includes(String(v)) ? String(v) : null);
const rowsOf = <T,>(result: unknown) => (result as { rows: T[] }).rows;

type Insert = {
  onConflictDoNothing: () => Promise<unknown>;
  onConflictDoUpdate: (config: { target: PgColumn; set: Record<string, SQL> }) => Promise<unknown>;
};

/**
 * Écriture d'une ligne : sans --merge, une ligne déjà présente est laissée telle quelle ;
 * avec --merge, ses colonnes fournies par Firestore sont mises à jour (les autres ne bougent pas).
 */
function save(query: Insert, table: PgTable & { id: PgColumn }, values: Record<string, unknown>, overrides: Record<string, SQL> = {}) {
  if (!merge) return query.onConflictDoNothing();
  const columns = (table as unknown as Record<string, PgColumn>);
  const set: Record<string, SQL> = {};
  for (const key of Object.keys(values)) {
    if (key === "id" || !columns[key]) continue;
    set[key] = sql.raw(`excluded."${columns[key].name}"`);
  }
  return query.onConflictDoUpdate({ target: table.id, set: { ...set, ...overrides } });
}

async function main() {
  console.log("Lecture de Firestore…");
  const [categories, locations, suppliers, rayons, clients, products, orders, receptions, alerts, history, documents] = await Promise.all([
    read("categories"),
    read("locations"),
    read("suppliers"),
    read("rayons"),
    read("clients"),
    read("products"),
    read("orders"),
    read("receptions"),
    read("stockAlerts"),
    read("history"),
    read("documents"),
  ]);
  if (dry) {
    console.log("Mode --dry : rien n'a été écrit.");
    process.exit(0);
  }

  const { db, close, driver } = await openDatabase();
  console.log(`Écriture dans ${driver === "pg" ? "PostgreSQL (DATABASE_URL)" : `PGlite (${process.env.PGLITE_DIR ?? "./data/pglite"})`}…`);
  const stats = { productsUpdated: 0, productsAdded: 0, stockChanges: 0, ordersUpdated: 0, ordersAdded: 0, images: 0 };

  await db.transaction(async (tx) => {
    if (replace) {
      console.log("Remplacement : vidage des données métier de la cible…");
      const names = BUSINESS_TABLES.map((table) => `"${getTableName(table)}"`).join(", ");
      await tx.execute(sql.raw(`truncate ${names} restart identity cascade`));
    }

    // État actuel de la cible : stocks (pour tracer les écarts), empreintes des photos, codes pro, factures.
    const existingProducts = new Map(
      rowsOf<{ id: string; stock: number; image: string | null; md5: string | null }>(
        await tx.execute(sql`select p.id, p.stock, p.image, md5(i.data) as md5 from products p left join images i on p.image = '/api/images/' || i.id`),
      ).map((r) => [r.id, r]),
    );
    const existingOrders = new Set(rowsOf<{ id: string }>(await tx.execute(sql`select id from orders`)).map((r) => r.id));
    const codeOwner = new Map(
      rowsOf<{ id: string; code: string }>(await tx.execute(sql`select id, pro_access_code as code from clients where pro_access_code is not null`)).map((r) => [r.code, r.id]),
    );
    const existingDocuments = new Set(rowsOf<{ id: string }>(await tx.execute(sql`select id from documents`)).map((r) => r.id));
    const usedNumbers = new Set(
      rowsOf<{ type: string; number: string }>(await tx.execute(sql`select type, number from documents where number is not null`)).map((r) => `${r.type}|${r.number}`),
    );

    for (const c of categories) {
      const values = { id: c.id, name: c.name ?? "Sans nom", parentId: c.parentId || null };
      await save(tx.insert(t.categories).values(values), t.categories, values);
    }
    for (const l of locations) {
      const values = { id: l.id, name: l.name ?? "Sans nom", groups: l.groups ?? [], aisleCount: num(l.aisleCount) ?? 0, rackCount: num(l.rackCount) ?? 0, heightCount: num(l.heightCount) ?? 0 };
      await save(tx.insert(t.locations).values(values), t.locations, values);
    }
    for (const s of suppliers) {
      const values = { id: s.id, name: s.name ?? "Sans nom" };
      await save(tx.insert(t.suppliers).values(values), t.suppliers, values);
    }
    for (const r of rayons) {
      const values = { id: r.id, name: r.name ?? "Sans nom" };
      await save(tx.insert(t.rayons).values(values), t.rayons, values);
    }

    const seenCodes = new Set<string>();
    for (const c of clients) {
      let code = normalizeProCode(c.proAccessCode);
      // Un code déjà pris (dans cet import ou par un autre client de la cible) n'est pas repris.
      if (code && (seenCodes.has(code) || (codeOwner.has(code) && codeOwner.get(code) !== c.id))) code = null;
      if (code) seenCodes.add(code);
      const values = {
        id: c.id,
        name: c.name ?? "Sans nom",
        address: c.address ?? "",
        postalCode: c.postalCode ?? "",
        city: c.city ?? "",
        phone: c.phone ?? "",
        proAccessCode: code,
        customPrices: c.customPrices ?? {},
        availableProductIds: Array.isArray(c.availableProductIds) && c.availableProductIds.length ? c.availableProductIds : null,
      };
      await save(tx.insert(t.clients).values(values), t.clients, values, {
        proAccessCode: sql`coalesce(excluded.pro_access_code, ${t.clients.proAccessCode})`,
      });
    }

    // Catégories : nom → identifiant (la sous-catégorie est cherchée sous sa catégorie parente).
    const mains = categories.filter((c) => !c.parentId);
    const stockChanges: { id: string; name: string; before: number; after: number }[] = [];
    for (const p of products) {
      const main = mains.find((c) => c.name === p.category);
      const sub = categories.find((c) => c.parentId && c.name === p.subCategory && (!main || c.parentId === main.id));
      const legacy = [p.barcode, ...(Array.isArray(p.barcodes) ? p.barcodes : [])].filter(Boolean);
      const existing = existingProducts.get(p.id);
      let image = str(p.image);
      if (image?.startsWith("data:")) {
        const payload = image.slice(image.indexOf(",") + 1);
        const md5 = createHash("md5").update(Buffer.from(payload, "base64")).digest("hex");
        if (existing?.md5 && existing.md5 === md5 && existing.image) {
          image = existing.image; // photo inchangée : rien à renvoyer
        } else {
          image = await storeDataUrlImage(tx, image).catch(() => null);
          stats.images += 1;
        }
      } else if (image?.includes("picsum.photos")) {
        image = null; // images aléatoires de démonstration
      }
      const margin = calculateMargin(num(p.sellingPrice), num(p.purchasePrice), tva(p.tva));
      const stock = num(p.stock) ?? 0;
      const values = {
        id: p.id,
        name: p.name ?? "Sans nom",
        invoiceName: str(p.invoiceName),
        categoryId: main?.id ?? null,
        subCategoryId: sub?.id ?? null,
        stock,
        stockMagasin: num(p.stockMagasin),
        stockReserve: num(p.stockReserve),
        image,
        isPack: !!p.isPack,
        packQuantity: num(p.packQuantity),
        isPricePerKg: !!p.isPricePerKg,
        barcode1: str(p.barcode1) ?? legacy[0] ?? null,
        barcode2: str(p.barcode2) ?? legacy[1] ?? null,
        cartonBarcode1: str(p.cartonBarcode1),
        cartonBarcode2: str(p.cartonBarcode2),
        locationId: str(p.locationId),
        aisle: str(p.aisle),
        rack: num(p.rack),
        height: num(p.height),
        supplierId: str(p.supplierId),
        rayonId: str(p.rayonId),
        dlc: str(p.dlc),
        purchasePrice: num(p.purchasePrice),
        sellingPrice: num(p.sellingPrice),
        tva: tva(p.tva),
        weight: num(p.weight),
        fragile: !!p.fragile,
        margin: isNaN(margin) ? null : Math.round(margin * 100) / 100,
        itemsPerPallet: num(p.itemsPerPallet),
        isStandby: !!p.isStandby,
        secondarySuppliers: Array.isArray(p.secondarySuppliers) ? p.secondarySuppliers : [],
      };
      await save(tx.insert(t.products).values(values), t.products, values, {
        // Pas de photo côté Firestore : on garde celle de la cible (ajoutée sur le nouveau site).
        image: sql`coalesce(excluded.image, ${t.products.image})`,
      });
      if (existing) {
        stats.productsUpdated += 1;
        if (merge && Math.abs((existing.stock ?? 0) - stock) > 1e-9) {
          stockChanges.push({ id: p.id, name: values.name, before: existing.stock ?? 0, after: stock });
        }
      } else {
        stats.productsAdded += 1;
      }
    }

    if (merge) {
      // Chaque écart de stock repris de l'ancien site reste visible dans le journal des mouvements.
      for (const change of stockChanges) {
        await tx.insert(t.stockMovements).values({
          productId: change.id,
          productName: change.name,
          type: "adjustment",
          quantity: Math.round((change.after - change.before) * 10000) / 10000,
          stockBefore: change.before,
          stockAfter: change.after,
          referenceType: "firestore_sync",
          referenceLabel: "Synchronisation avec l'ancien site",
          userName: "Import Firestore",
        });
      }
      stats.stockChanges = stockChanges.length;
      // Lots plus gros que le stock repris : ils ne correspondent plus à rien, on les retire.
      await tx.execute(sql`
        delete from product_lots l
        using (select product_id, sum(quantity) as total from product_lots group by product_id) s, products p
        where l.product_id = s.product_id and p.id = s.product_id and s.total > p.stock`);
    }

    const archiveBefore = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    for (const o of orders) {
      const delivered = o.status === "Livré";
      const values = {
        id: o.id,
        name: str(o.name),
        requester: o.requester ?? "Inconnu",
        requesterRole: ["Patron", "Magasin", "Dépôt", "Caucri"].includes(o.requester) ? o.requester : o.clientId ? "Pro" : null,
        clientId: str(o.clientId),
        status: o.status ?? "Panier",
        items: (o.items ?? []).map((i: Raw) => clean({ ...i, quantity: undefined, tva: tva(i.tva) ?? undefined })),
        preparedItems: o.preparedItems ?? {},
        date: date(o.date) ?? new Date(),
        validationDate: date(o.validationDate),
        deliveredAt: delivered ? date(o.validationDate) ?? date(o.date) : null,
        isPartial: !!o.isPartial,
        isAcknowledged: !!o.isAcknowledged,
        note: str(o.note),
        requestedDeliveryDate: date(o.requestedDeliveryDate),
        archivedAt: delivered && (date(o.date) ?? new Date()) < archiveBefore ? new Date() : null,
      };
      await save(tx.insert(t.orders).values(values), t.orders, values, {
        // Une date de livraison ou d'archivage déjà connue (plus précise) est conservée.
        deliveredAt: sql`case when excluded.status = 'Livré' then coalesce(${t.orders.deliveredAt}, excluded.delivered_at) else excluded.delivered_at end`,
        archivedAt: sql`coalesce(${t.orders.archivedAt}, excluded.archived_at)`,
      });
      if (existingOrders.has(o.id)) stats.ordersUpdated += 1;
      else stats.ordersAdded += 1;
    }

    for (const r of receptions) {
      const status = ["Demande", "En attente", "Préparation", "Validé"].includes(r.status) ? r.status : r.status === "Vérifié" ? "Validé" : "En attente";
      const values = {
        id: r.id,
        name: str(r.name),
        creator: r.creator ?? "Inconnu",
        items: r.items ?? [],
        status,
        date: date(r.date) ?? new Date(),
        note: str(r.note),
        isPartial: !!r.isPartial,
        validatedAt: status === "Validé" ? date(r.date) : null,
      };
      await save(tx.insert(t.receptions).values(values), t.receptions, values, {
        validatedAt: sql`case when excluded.status = 'Validé' then coalesce(${t.receptions.validatedAt}, excluded.validated_at) else null end`,
      });
    }

    for (const a of alerts) {
      const values = { id: a.id, name: a.name ?? "Alerte", creator: a.creator ?? "Inconnu", items: a.items ?? [], status: a.status === "Fermé" ? "Fermé" : "Ouvert", date: date(a.date) ?? new Date() };
      await save(tx.insert(t.stockAlerts).values(values), t.stockAlerts, values);
    }

    // Historique : une entrée ne change jamais, on ajoute seulement les nouvelles.
    for (const h of history)
      await tx
        .insert(t.activityLog)
        .values({ id: h.id, type: h.action ?? "stock_update", entityId: str(h.itemId), details: h.details ?? "", userName: h.user ?? "Inconnu", createdAt: date(h.date) ?? new Date() })
        .onConflictDoNothing();

    // Anciens documents de facturation : conservés comme documents finalisés, sans renumérotation.
    // Un document déjà présent n'est jamais modifié (une facture finalisée est figée).
    for (const d of documents) {
      if (existingDocuments.has(d.id)) continue;
      const client = clients.find((c) => c.id === d.clientId);
      let legacyNumber = `ANC-${d.name ?? d.id.slice(0, 6)}`;
      for (let n = 2; usedNumbers.has(`${d.type}|${legacyNumber}`); n++) legacyNumber = `ANC-${d.name ?? d.id.slice(0, 6)}-${n}`;
      usedNumbers.add(`${d.type}|${legacyNumber}`);
      await tx
        .insert(t.documents)
        .values({
          id: d.id,
          type: d.type ?? "Facture",
          status: d.status === "En attente" ? "Brouillon" : "Finalisé",
          number: d.status === "En attente" ? null : legacyNumber,
          reference: d.name ?? "",
          clientId: str(d.clientId),
          clientSnapshot: client
            ? { name: client.name, address: client.address ?? "", postalCode: client.postalCode ?? "", city: client.city ?? "", phone: client.phone }
            : d.clientName
              ? { name: d.clientName, address: "", postalCode: "", city: "" }
              : null,
          items: (d.items ?? []).map((i: Raw) => clean({ ...i, tva: tva(i.tva) ?? "20" })),
          totals: d.totals ?? { totalHT: 0, totalTTC: 0, taxes: {} },
          date: date(d.date) ?? new Date(),
          finalizedAt: d.status === "En attente" ? null : date(d.date),
        })
        .onConflictDoNothing();
    }
  });

  // Une relance de l'import ne doit pas laisser de photos orphelines.
  await db.execute(sql`
    delete from images
    where ('/api/images/' || id) not in (select image from products where image is not null)
      and ('/api/images/' || id) not in (select jsonb_array_elements_text(attachments) from stock_movements)`);
  console.log(
    `  Produits : ${stats.productsAdded} ajouté(s), ${stats.productsUpdated} déjà présent(s)${merge ? ` (${stats.stockChanges} stock(s) mis à jour)` : ""}.`,
  );
  console.log(`  Commandes : ${stats.ordersAdded} ajoutée(s), ${stats.ordersUpdated} déjà présente(s).`);
  console.log(`  ${stats.images} photo(s) transférée(s).`);
  console.log(merge ? "Fusion terminée." : "Import terminé.");
  await close();
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
