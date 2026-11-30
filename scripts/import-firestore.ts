try { process.loadEnvFile?.(); } catch { /* pas de fichier .env */ }
/**
 * Import ponctuel des données Firestore vers la nouvelle base (PostgreSQL ou PGlite).
 *
 *   npm run import:firestore            (cible : DATABASE_URL, sinon ./data/pglite)
 *   npm run import:firestore -- --dry   (lecture seule, affiche les volumes)
 *
 * Nécessite les variables FIREBASE_API_KEY et FIREBASE_PROJECT_ID (voir .env.example).
 * Les identifiants sont conservés : les liens entre commandes, produits et clients restent valides.
 * Les catégories, stockées par nom dans Firestore, sont converties en identifiants.
 * Les photos en base64 sont transférées dans la table images.
 */
import { initializeApp } from "firebase/app";
import { collection, getDocs, getFirestore } from "firebase/firestore";
import { sql } from "drizzle-orm";
import { openDatabase } from "../src/server/db";
import * as t from "../src/server/db/schema";
import { normalizeProCode } from "../src/server/services/clients";
import { storeDataUrlImage } from "../src/server/services/images";
import { calculateMargin } from "../src/lib/pricing";

type Raw = Record<string, any>;

const dry = process.argv.includes("--dry");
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
  console.log(`Écriture dans ${driver === "pg" ? "PostgreSQL" : "PGlite (./data/pglite)"}…`);

  await db.transaction(async (tx) => {
    for (const c of categories) await tx.insert(t.categories).values({ id: c.id, name: c.name ?? "Sans nom", parentId: c.parentId || null }).onConflictDoNothing();
    for (const l of locations)
      await tx
        .insert(t.locations)
        .values({ id: l.id, name: l.name ?? "Sans nom", groups: l.groups ?? [], aisleCount: num(l.aisleCount) ?? 0, rackCount: num(l.rackCount) ?? 0, heightCount: num(l.heightCount) ?? 0 })
        .onConflictDoNothing();
    for (const s of suppliers) await tx.insert(t.suppliers).values({ id: s.id, name: s.name ?? "Sans nom" }).onConflictDoNothing();
    for (const r of rayons) await tx.insert(t.rayons).values({ id: r.id, name: r.name ?? "Sans nom" }).onConflictDoNothing();

    const seenCodes = new Set<string>();
    for (const c of clients) {
      let code = normalizeProCode(c.proAccessCode);
      if (code && seenCodes.has(code)) code = null;
      if (code) seenCodes.add(code);
      await tx
        .insert(t.clients)
        .values({
          id: c.id,
          name: c.name ?? "Sans nom",
          address: c.address ?? "",
          postalCode: c.postalCode ?? "",
          city: c.city ?? "",
          phone: c.phone ?? "",
          proAccessCode: code,
          customPrices: c.customPrices ?? {},
          availableProductIds: Array.isArray(c.availableProductIds) && c.availableProductIds.length ? c.availableProductIds : null,
        })
        .onConflictDoNothing();
    }

    // Catégories : nom → identifiant (la sous-catégorie est cherchée sous sa catégorie parente).
    const mains = categories.filter((c) => !c.parentId);
    let images = 0;
    for (const p of products) {
      const main = mains.find((c) => c.name === p.category);
      const sub = categories.find((c) => c.parentId && c.name === p.subCategory && (!main || c.parentId === main.id));
      const legacy = [p.barcode, ...(Array.isArray(p.barcodes) ? p.barcodes : [])].filter(Boolean);
      let image = str(p.image);
      if (image?.startsWith("data:")) {
        image = await storeDataUrlImage(tx, image).catch(() => null);
        images += 1;
      } else if (image?.includes("picsum.photos")) {
        image = null; // images aléatoires de démonstration
      }
      const margin = calculateMargin(num(p.sellingPrice), num(p.purchasePrice), tva(p.tva));
      await tx
        .insert(t.products)
        .values({
          id: p.id,
          name: p.name ?? "Sans nom",
          invoiceName: str(p.invoiceName),
          categoryId: main?.id ?? null,
          subCategoryId: sub?.id ?? null,
          stock: num(p.stock) ?? 0,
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
        })
        .onConflictDoNothing();
    }
    console.log(`  ${images} photo(s) transférée(s).`);

    const archiveBefore = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    for (const o of orders) {
      const delivered = o.status === "Livré";
      await tx
        .insert(t.orders)
        .values({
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
        })
        .onConflictDoNothing();
    }

    for (const r of receptions) {
      const status = ["Demande", "En attente", "Préparation", "Validé"].includes(r.status) ? r.status : r.status === "Vérifié" ? "Validé" : "En attente";
      await tx
        .insert(t.receptions)
        .values({
          id: r.id,
          name: str(r.name),
          creator: r.creator ?? "Inconnu",
          items: r.items ?? [],
          status,
          date: date(r.date) ?? new Date(),
          note: str(r.note),
          isPartial: !!r.isPartial,
          validatedAt: status === "Validé" ? date(r.date) : null,
        })
        .onConflictDoNothing();
    }

    for (const a of alerts)
      await tx
        .insert(t.stockAlerts)
        .values({ id: a.id, name: a.name ?? "Alerte", creator: a.creator ?? "Inconnu", items: a.items ?? [], status: a.status === "Fermé" ? "Fermé" : "Ouvert", date: date(a.date) ?? new Date() })
        .onConflictDoNothing();

    for (const h of history)
      await tx
        .insert(t.activityLog)
        .values({ id: h.id, type: h.action ?? "stock_update", entityId: str(h.itemId), details: h.details ?? "", userName: h.user ?? "Inconnu", createdAt: date(h.date) ?? new Date() })
        .onConflictDoNothing();

    // Anciens documents de facturation : conservés comme documents finalisés, sans renumérotation.
    const usedNumbers = new Set<string>();
    for (const d of documents) {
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
  await db.execute(sql`delete from images where ('/api/images/' || id) not in (select image from products where image is not null)`);
  console.log("Import terminé.");
  await close();
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

