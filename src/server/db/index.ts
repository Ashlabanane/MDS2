import path from "node:path";
import fs from "node:fs";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { seedIfEmpty } from "./seed";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Executor = Db | Tx;

type Handle = { db: Db; close: () => Promise<void>; driver: "pg" | "pglite" };

const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");

async function openPostgres(url: string): Promise<Handle> {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const pool = new Pool({
    connectionString: url,
    // Sur Vercel, chaque instance de fonction a son propre pool : on reste petit (la base fait le reste via son pooler).
    max: Number(process.env.DATABASE_POOL_SIZE ?? (process.env.VERCEL ? 3 : 10)),
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });
  const db = drizzle(pool, { schema });
  // Sur Vercel, les migrations passent au build (npm run vercel-build) : inutile de les revérifier
  // à chaque démarrage à froid d'une fonction.
  if (!process.env.VERCEL || process.env.DB_FORCE_MIGRATE === "1") await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return { db: db as unknown as Db, close: () => pool.end(), driver: "pg" };
}

async function openPglite(dataDir: string): Promise<Handle> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  if (!dataDir.startsWith("memory://")) fs.mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return { db: db as unknown as Db, close: () => client.close(), driver: "pglite" };
}

export async function openDatabase(options: { url?: string; dataDir?: string; seed?: boolean } = {}): Promise<Handle> {
  const url = options.url ?? process.env.DATABASE_URL;
  // Hébergement sans disque persistant (Vercel) : PGlite perdrait les données à chaque redémarrage.
  if (!url && process.env.VERCEL) {
    throw new Error("DATABASE_URL manquant : reliez une base PostgreSQL (Neon) au projet Vercel.");
  }
  const handle = url
    ? await openPostgres(url)
    : await openPglite(options.dataDir ?? process.env.PGLITE_DIR ?? path.join(process.cwd(), "data", "pglite"));
  if (options.seed !== false) await seedIfEmpty(handle.db);
  return handle;
}

const globalForDb = globalThis as unknown as { __mdsDb?: Promise<Handle> };

/** Base partagée par toute l'application (créée et migrée au premier appel). */
export async function getDb(): Promise<Db> {
  if (!globalForDb.__mdsDb) {
    globalForDb.__mdsDb = openDatabase().catch((error) => {
      globalForDb.__mdsDb = undefined;
      throw error;
    });
  }
  return (await globalForDb.__mdsDb).db;
}

/** Remplace la base partagée (tests). */
export function setDbForTests(handle: Handle | undefined) {
  globalForDb.__mdsDb = handle ? Promise.resolve(handle) : undefined;
}

export { schema };
