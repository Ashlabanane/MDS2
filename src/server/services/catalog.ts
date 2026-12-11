import { asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Category, Location, Rayon, Supplier } from "@/lib/types";
import type { Db, Executor } from "../db";
import { categories, locations, products, rayons, suppliers } from "../db/schema";
import { badRequest, clean, notFound } from "../http";

export const CATALOG_ENTITIES = ["categories", "locations", "suppliers", "rayons"] as const;
export type CatalogEntity = (typeof CATALOG_ENTITIES)[number];

const name = z.string().trim().min(1, "Le nom est obligatoire.");
const count = z.number().int().min(0).max(500).optional();

export const catalogSchemas = {
  categories: z.object({ name, parentId: z.string().nullish() }),
  locations: z.object({
    name,
    groups: z.array(z.string()).optional(),
    aisleCount: count,
    rackCount: count,
    heightCount: count,
  }),
  suppliers: z.object({ name, email: z.string().nullish(), phone: z.string().nullish() }),
  rayons: z.object({ name }),
} as const;

const tables = { categories, locations, suppliers, rayons };

export function isCatalogEntity(value: string): value is CatalogEntity {
  return (CATALOG_ENTITIES as readonly string[]).includes(value);
}

export type Catalog = {
  categories: Category[];
  locations: Location[];
  suppliers: Supplier[];
  rayons: Rayon[];
};

export async function listCatalog(db: Executor): Promise<Catalog> {
  const [cats, locs, sups, rays] = await Promise.all([
    db.select().from(categories).orderBy(asc(categories.name)),
    db.select().from(locations).orderBy(asc(locations.name)),
    db.select().from(suppliers).orderBy(asc(suppliers.name)),
    db.select().from(rayons).orderBy(asc(rayons.name)),
  ]);
  const strip = <T extends { updatedAt?: Date }>({ updatedAt: _u, ...rest }: T) => clean(rest as Record<string, unknown>);
  return {
    categories: cats.map(strip) as Category[],
    locations: locs.map(strip) as Location[],
    suppliers: sups.map(strip) as Supplier[],
    rayons: rays.map(strip) as Rayon[],
  };
}

export async function catalogVersion(db: Executor): Promise<string> {
  const result = await db.execute(sql`
    select concat_ws('-',
      (select coalesce(extract(epoch from max(updated_at)),0) || ':' || count(*) from categories),
      (select coalesce(extract(epoch from max(updated_at)),0) || ':' || count(*) from locations),
      (select coalesce(extract(epoch from max(updated_at)),0) || ':' || count(*) from suppliers),
      (select coalesce(extract(epoch from max(updated_at)),0) || ':' || count(*) from rayons)) as v`);
  return String((result as unknown as { rows: { v: string }[] }).rows[0]?.v ?? "0");
}

export async function createCatalogItem(db: Executor, entity: CatalogEntity, input: unknown) {
  const data = catalogSchemas[entity].parse(input);
  const parentId = entity === "categories" ? (data as { parentId?: string | null }).parentId : undefined;
  if (parentId) {
    const [parent] = await db.select().from(categories).where(eq(categories.id, parentId));
    if (!parent) throw badRequest("Catégorie parente introuvable.");
    if (parent.parentId) throw badRequest("Une sous-catégorie ne peut pas avoir de sous-catégorie.");
  }
  const id = crypto.randomUUID();
  await db.insert(tables[entity]).values({ ...data, id } as never);
  return { id, ...data };
}

export async function updateCatalogItem(db: Executor, entity: CatalogEntity, id: string, input: unknown) {
  const data = catalogSchemas[entity].partial().parse(input);
  const table = tables[entity];
  const updated = await db.update(table).set(data as never).where(eq(table.id, id)).returning({ id: table.id });
  if (!updated.length) throw notFound();
  return { id, ...data };
}

/** Suppression avec détachement des produits liés (par identifiant : aucune collision de noms possible). */
export async function deleteCatalogItem(db: Db, entity: CatalogEntity, id: string) {
  await db.transaction(async (tx) => {
    if (entity === "categories") {
      const [category] = await tx.select().from(categories).where(eq(categories.id, id));
      if (!category) throw notFound();
      if (!category.parentId) {
        const children = await tx.select({ id: categories.id }).from(categories).where(eq(categories.parentId, id));
        const childIds = children.map((c) => c.id);
        await tx.update(products).set({ categoryId: null, subCategoryId: null }).where(eq(products.categoryId, id));
        if (childIds.length) {
          await tx.update(products).set({ subCategoryId: null }).where(inArray(products.subCategoryId, childIds));
          await tx.delete(categories).where(inArray(categories.id, childIds));
        }
      } else {
        await tx.update(products).set({ subCategoryId: null }).where(eq(products.subCategoryId, id));
      }
      await tx.delete(categories).where(eq(categories.id, id));
      return;
    }
    const column = { locations: products.locationId, suppliers: products.supplierId, rayons: products.rayonId }[entity];
    const field = { locations: "locationId", suppliers: "supplierId", rayons: "rayonId" }[entity];
    await tx.update(products).set({ [field]: null }).where(eq(column as typeof products.locationId, id));
    const table = tables[entity];
    const deleted = await tx.delete(table).where(eq(table.id, id)).returning({ id: table.id });
    if (!deleted.length) throw notFound();
  });
}
