import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db";
import { orders } from "@/server/db/schema";
import { mergeDelta } from "@/lib/delta";
import { createProduct, deleteProduct, productsDelta, updateProduct } from "@/server/services/products";
import { createOrder, ordersDelta } from "@/server/services/orders";
import { createCatalogItem, updateCatalogItem } from "@/server/services/catalog";
import { addLot } from "@/server/services/lots";
import { buffer, createTestDb, patron } from "./helpers";

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "fr");

describe("fusion des différences (client)", () => {
  const items = [
    { id: "a", name: "Ail" },
    { id: "c", name: "Citron" },
  ];
  it("ajoute, remplace et garde l'ordre", () => {
    const merged = mergeDelta(items, { changed: [{ id: "b", name: "Basilic" }, { id: "c", name: "Cumin" }], count: 3, serverTime: "" }, byName);
    expect(merged?.map((i) => i.name)).toEqual(["Ail", "Basilic", "Cumin"]);
  });
  it("retire les éléments archivés", () => {
    expect(mergeDelta(items, { removed: ["a"], count: 1, serverTime: "" }, byName)?.map((i) => i.id)).toEqual(["c"]);
  });
  it("demande un rechargement complet si un élément a disparu ou si le serveur l'exige", () => {
    expect(mergeDelta(items, { changed: [], count: 1, serverTime: "" }, byName)).toBeNull();
    expect(mergeDelta(items, { full: true, serverTime: "" }, byName)).toBeNull();
  });
});

describe("différences côté serveur", () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
  });
  afterAll(async () => close());

  const tick = () => new Promise((r) => setTimeout(r, 20));

  it("produits : seulement les fiches modifiées depuis, lots compris ; catégories renommées = rechargement", async () => {
    const a = await createProduct(db, patron, buffer(), { name: "Avoine", stock: 3 });
    const b = await createProduct(db, patron, buffer(), { name: "Boulgour", stock: 3 });
    await tick();
    const since = new Date();
    await tick();
    expect((await productsDelta(db, since)).changed).toEqual([]);

    await updateProduct(db, patron, buffer(), a.id, { stock: 1 });
    await addLot(db, patron, buffer(), b.id, { quantity: 2, dlc: "2027-01-01T00:00:00.000Z" });
    const delta = await productsDelta(db, since);
    expect(delta.changed?.map((p) => p.name).sort()).toEqual(["Avoine", "Boulgour"]);
    expect(delta.changed?.find((p) => p.id === b.id)?.lots).toHaveLength(1);
    expect(delta.serverTime).toMatch(/^\d{4}-/);

    // Suppression : rien dans `changed`, mais le nombre baisse (le client recharge).
    const before = delta.count!;
    await deleteProduct(db, patron, a.id);
    expect((await productsDelta(db, new Date())).count).toBe(before - 1);

    const cat = await createCatalogItem(db, "categories", { name: "Céréales" });
    await tick();
    const later = new Date();
    await tick();
    await updateCatalogItem(db, "categories", cat.id, { name: "Céréales & graines" });
    expect((await productsDelta(db, later)).full).toBe(true);
  });

  it("commandes : modifiées dans changed, archivées dans removed", async () => {
    const order = await createOrder(db, patron, buffer(), { status: "En attente", items: [] });
    await tick();
    const since = new Date();
    await tick();
    expect((await ordersDelta(db, since)).changed).toEqual([]);
    await db.update(orders).set({ archivedAt: new Date() }).where(eq(orders.id, order.id));
    const delta = await ordersDelta(db, since);
    expect(delta.removed).toEqual([order.id]);
    expect(delta.changed).toEqual([]);
  });
});
