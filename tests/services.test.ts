import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db";
import { products, stockMovements } from "@/server/db/schema";
import { createCatalogItem, deleteCatalogItem, listCatalog, updateCatalogItem } from "@/server/services/catalog";
import { createProduct, getProduct, listProducts, productStats, updateProduct } from "@/server/services/products";
import { createReception, cancelReception, finalizeReception } from "@/server/services/receptions";
import { addToCart, archiveOldOrders, createOrder, deliverOrder, listOrders, setOrderPrepared, updateOrder } from "@/server/services/orders";
import { createClient } from "@/server/services/clients";
import {
  createDraft,
  createFromDocument,
  deleteDraft,
  finalizeDocument,
  updateDraft,
} from "@/server/services/documents";
import { authenticate } from "@/server/services/users";
import { buildReport } from "@/server/services/reports";
import { buffer, createTestDb, depot, patron } from "./helpers";

let db: Db;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
});
afterAll(async () => close());

const stockOf = async (id: string) => (await getProduct(db, id)).stock;

describe("comptes", () => {
  it("crée les comptes initiaux et vérifie les mots de passe", async () => {
    expect(await authenticate(db, "Arul", "AdminMonde")).toMatchObject({ role: "Patron" });
    expect(await authenticate(db, "arul", "mauvais")).toBeNull();
  });
});

describe("catégories liées par identifiant", () => {
  it("renommer une sous-catégorie homonyme ne touche que ses produits", async () => {
    const a = await createCatalogItem(db, "categories", { name: "Épicerie" });
    const b = await createCatalogItem(db, "categories", { name: "Boissons" });
    const subA = await createCatalogItem(db, "categories", { name: "Autres", parentId: a.id });
    const subB = await createCatalogItem(db, "categories", { name: "Autres", parentId: b.id });
    const pa = await createProduct(db, patron, buffer(), { name: "Riz", categoryId: a.id, subCategoryId: subA.id });
    const pb = await createProduct(db, patron, buffer(), { name: "Sirop", categoryId: b.id, subCategoryId: subB.id });

    await updateCatalogItem(db, "categories", subA.id, { name: "Divers" });
    expect((await getProduct(db, pa.id)).subCategory).toBe("Divers");
    expect((await getProduct(db, pb.id)).subCategory).toBe("Autres");

    await deleteCatalogItem(db, "categories", b.id);
    const cat = await listCatalog(db);
    expect(cat.categories.find((c) => c.id === subB.id)).toBeUndefined();
    expect((await getProduct(db, pb.id)).categoryId).toBeUndefined();
  });
});

describe("stock et réceptions", () => {
  it("enregistre un mouvement pour chaque changement de stock", async () => {
    const p = await createProduct(db, patron, buffer(), { name: "Huile", stock: 10, sellingPrice: 6, purchasePrice: 3, tva: "5.5" });
    await updateProduct(db, patron, buffer(), p.id, { stock: 7 });
    const moves = await db.select().from(stockMovements).where(eq(stockMovements.productId, p.id));
    expect(moves.map((m) => m.quantity).sort()).toEqual([-3, 10].sort());
    expect(p.margin).toBeCloseTo(47.25, 1);
  });

  it("valide une réception une seule fois et l'annulation rétablit le stock", async () => {
    const p = await createProduct(db, patron, buffer(), { name: "Farine", stock: 2 });
    const { reception } = await createReception(db, patron, {
      status: "En attente",
      items: [{ productId: p.id, productName: "FARINE", quantity: 5 }],
    });
    await finalizeReception(db, depot, buffer(), reception.id);
    expect(await stockOf(p.id)).toBe(7); // quantité attendue si aucune saisie
    await expect(finalizeReception(db, depot, buffer(), reception.id)).rejects.toThrow(/déjà validée/);

    await cancelReception(db, patron, buffer(), reception.id);
    expect(await stockOf(p.id)).toBe(2);
    await finalizeReception(db, depot, buffer(), reception.id, [{ productId: p.id, productName: "FARINE", quantity: 5, receivedQuantity: 4 }]);
    expect(await stockOf(p.id)).toBe(6);
  });

  it("ne met à jour que les prix réellement modifiés à la validation", async () => {
    const same = await createProduct(db, patron, buffer(), { name: "Sucre", purchasePrice: 1, sellingPrice: 2, tva: "5.5" });
    const changed = await createProduct(db, patron, buffer(), { name: "Sel", purchasePrice: 1, sellingPrice: 2, tva: "5.5" });
    const { priceChanges } = await createReception(db, patron, {
      status: "Préparation",
      items: [
        { productId: same.id, productName: "SUCRE", quantity: 1, purchasePrice: 1 },
        { productId: changed.id, productName: "SEL", quantity: 1, purchasePrice: 1.2 },
      ],
    });
    expect(priceChanges.map((c) => c.product.id)).toEqual([changed.id]);
    expect((await getProduct(db, changed.id)).purchasePrice).toBe(1.2);
  });
});

describe("commandes", () => {
  it("livre une seule fois, décrémente le stock et garde l'historique après archivage", async () => {
    const p = await createProduct(db, patron, buffer(), { name: "Bière", stock: 10, isPack: true, packQuantity: 6, sellingPrice: 1.5, tva: "20" });
    const order = await createOrder(db, patron, buffer(), {
      status: "En attente",
      items: [
        { productId: p.id, originalQuantity: 2, orderAsUnits: false },
        { productId: p.id, originalQuantity: 3, orderAsUnits: true },
      ],
    });
    await updateOrder(db, patron, buffer(), order.id, { status: "Validé" });
    await expect(deliverOrder(db, depot, buffer(), order.id)).rejects.toThrow(/pas encore préparés/);
    await setOrderPrepared(db, order.id, p.id, true);
    const delivered = await deliverOrder(db, depot, buffer(), order.id);
    expect(delivered.status).toBe("Livré");
    expect(await stockOf(p.id)).toBeCloseTo(10 - 2 - 0.5);
    await expect(deliverOrder(db, depot, buffer(), order.id)).rejects.toThrow(/déjà été livrée/);

    await db.update((await import("@/server/db/schema")).orders).set({ deliveredAt: new Date("2020-01-01") });
    expect(await archiveOldOrders(db, 14)).toBeGreaterThan(0);
    expect((await listOrders(db)).find((o) => o.id === order.id)).toBeUndefined();
    const stats = await productStats(db);
    expect(stats.deliveredUnits[p.id]).toBe(2 * 6 + 3);
  });

  it("panier : fixe la quantité puis retire la ligne", async () => {
    const p = await createProduct(db, patron, buffer(), { name: "Thé" });
    const magasin = { userId: "u-mag", name: "Magasin", role: "Magasin" as const };
    let cart = await addToCart(db, magasin, { productId: p.id, quantity: 3, orderAsUnits: true });
    cart = await addToCart(db, magasin, { productId: p.id, quantity: 5, orderAsUnits: true });
    expect(cart?.items.find((i) => i.productId === p.id)?.originalQuantity).toBe(5);
    cart = await addToCart(db, magasin, { productId: p.id, quantity: 0, orderAsUnits: true });
    expect(cart?.items.find((i) => i.productId === p.id)).toBeUndefined();
  });

  it("refuse d'ajouter un produit en stand-by mais garde les lignes existantes modifiables", async () => {
    const p = await createProduct(db, patron, buffer(), { name: "Bière", isPack: true, packQuantity: 24 });
    const order = await createOrder(db, patron, buffer(), { status: "En attente", items: [{ productId: p.id, originalQuantity: 2, orderAsUnits: true }] });
    await updateProduct(db, patron, buffer(), p.id, { isStandby: true });
    await expect(createOrder(db, patron, buffer(), { items: [{ productId: p.id, originalQuantity: 1 }] })).rejects.toThrow(/stand-by/);
    await expect(addToCart(db, patron, { productId: p.id, quantity: 1, orderAsUnits: false })).rejects.toThrow(/stand-by/);
    const updated = await updateOrder(db, patron, buffer(), order.id, { items: [{ productId: p.id, productName: "BIÈRE", originalQuantity: 3, orderAsUnits: true }] });
    expect(updated.items[0]).toMatchObject({ originalQuantity: 3, orderAsUnits: true });
  });
});

describe("facturation conforme", () => {
  it("numérote à la finalisation, interdit la modification et permet un avoir", async () => {
    const client = await createClient(db, { name: "Resto", address: "1 rue", postalCode: "76600", city: "Le Havre", phone: "" });
    const p = await createProduct(db, patron, buffer(), { name: "Sucre", sellingPrice: 2.11, tva: "5.5", purchasePrice: 1 });
    const draft = await createDraft(db, patron, {
      type: "Facture",
      clientId: client.id,
      items: [{ productId: p.id, productName: "SUCRE", originalQuantity: 10, sellingPrice: 2.11, tva: "5.5" }],
    });
    expect(draft.totals.totalTTC).toBe(21.1);
    expect(draft.number).toBeUndefined();

    const f1 = await finalizeDocument(db, patron, draft.id, { saveCustomPrices: true });
    const year = new Date().getFullYear();
    expect(f1.number).toBe(`F-${year}-00001`);
    expect(f1.clientSnapshot?.name).toBe("Resto");
    await expect(updateDraft(db, f1.id, { reference: "x" })).rejects.toThrow(/avoir/);
    await expect(deleteDraft(db, f1.id)).rejects.toThrow();

    const second = await createFromDocument(db, patron, f1.id, "Facture");
    const f2 = await finalizeDocument(db, patron, second.id);
    expect(f2.number).toBe(`F-${year}-00002`);

    const avoir = await createFromDocument(db, patron, f1.id, "Avoir");
    const a1 = await finalizeDocument(db, patron, avoir.id);
    expect(a1.number).toBe(`AV-${year}-00001`);

    const report = await buildReport(db, new Date(Date.now() - 86400000), new Date(Date.now() + 86400000));
    expect(report.sales.invoices).toBe(2);
    expect(report.sales.creditNotes).toBe(1);
    expect(report.sales.totalHT).toBeCloseTo(20, 1);
  });
});

describe("liste produits", () => {
  it("expose les noms de catégorie calculés et une image par défaut", async () => {
    const all = await listProducts(db);
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((p) => typeof p.image === "string")).toBe(true);
    const [row] = await db.select().from(products).limit(1);
    expect(row).toBeTruthy();
  });
});
