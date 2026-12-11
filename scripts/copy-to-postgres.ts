try { process.loadEnvFile?.(); } catch { /* pas de fichier .env */ }
/**
 * Copie ponctuelle de la base locale PGlite (./data/pglite) vers PostgreSQL (DATABASE_URL),
 * par exemple la base Neon d'un déploiement Vercel.
 *
 *   DATABASE_URL=postgres://… npm run db:copy
 *   DATABASE_URL=postgres://… npm run db:copy -- --force   (remplace une base cible déjà remplie)
 *
 * La base locale n'est jamais modifiée : le script travaille sur une copie temporaire.
 * La cible est vidée puis remplie à l'identique (identifiants et numéros de commande conservés).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { openDatabase, type Db } from "../src/server/db";
import * as schema from "../src/server/db/schema";

const force = process.argv.includes("--force");
const targetUrl = process.env.DATABASE_URL;
const sourceDir = process.env.PGLITE_DIR ?? path.join(process.cwd(), "data", "pglite");

type Row = Record<string, unknown>;
type Column = { name: string; type: string; identity: boolean };

const rowsOf = (result: unknown) => (result as { rows: Row[] }).rows;
const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

async function columnsOf(db: Db, table: string): Promise<Column[]> {
  const result = await db.execute(sql`
    select column_name, data_type, is_identity
    from information_schema.columns
    where table_schema = 'public' and table_name = ${table}
    order by ordinal_position`);
  return rowsOf(result).map((r) => ({ name: String(r.column_name), type: String(r.data_type), identity: r.is_identity === "YES" }));
}

/** jsonb : envoyé en texte JSON (sinon le pilote transforme les tableaux en tableaux PostgreSQL). */
function toParam(value: unknown, column: Column) {
  if (value === null || value === undefined) return null;
  if (column.type === "jsonb" || column.type === "json") return JSON.stringify(value);
  if (column.type === "bytea" && value instanceof Uint8Array) return Buffer.from(value);
  return value;
}

async function main() {
  if (!targetUrl) throw new Error("DATABASE_URL (base cible) est requis.");
  if (!fs.existsSync(path.join(sourceDir, "PG_VERSION"))) throw new Error(`Base locale introuvable : ${sourceDir}`);

  // Copie de travail : la base locale reste intacte, même si l'application tourne.
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "mds-copy-"));
  console.log(`Copie de la base locale vers ${workDir}…`);
  fs.cpSync(sourceDir, workDir, { recursive: true });
  fs.rmSync(path.join(workDir, "postmaster.pid"), { force: true });

  const source = await openDatabase({ dataDir: workDir, url: "", seed: false });
  const target = await openDatabase({ url: targetUrl, seed: false });
  try {
    // Ordre de déclaration du schéma : une table référencée (products) passe avant celle qui la référence (product_lots).
    const tables = (Object.values(schema) as unknown[]).filter((value): value is PgTable => is(value, PgTable)).map((table) => getTableName(table));

    const [{ n }] = rowsOf(
      await target.db.execute(sql`select (select count(*) from products) + (select count(*) from orders) + (select count(*) from clients) as n`),
    ) as { n: string | number }[];
    if (Number(n) > 0 && !force) {
      throw new Error("La base cible contient déjà des produits, commandes ou clients. Relancez avec --force pour la remplacer.");
    }

    console.log("Vidage de la base cible…");
    await target.db.execute(sql.raw(`truncate ${tables.map(quote).join(", ")} restart identity cascade`));

    for (const table of tables) {
      const columns = await columnsOf(target.db, table);
      const names = columns.map((c) => quote(c.name)).join(", ");
      const rows = rowsOf(await source.db.execute(sql.raw(`select ${names} from ${quote(table)}`)));
      const batchSize = table === "images" ? 10 : 200;
      const overriding = columns.some((c) => c.identity) ? " overriding system value" : "";
      for (let i = 0; i < rows.length; i += batchSize) {
        const batch = rows.slice(i, i + batchSize);
        const values = batch.map((row) => sql`(${sql.join(columns.map((c) => sql`${toParam(row[c.name], c)}`), sql`, `)})`);
        await target.db.execute(sql`insert into ${sql.raw(quote(table))} (${sql.raw(names)})${sql.raw(overriding)} values ${sql.join(values, sql`, `)}`);
      }
      // Les numéros auto (commandes, réceptions) repartent après le plus grand numéro copié.
      for (const column of columns.filter((c) => c.identity)) {
        await target.db.execute(
          sql.raw(
            `select setval(pg_get_serial_sequence('${quote(table)}', '${column.name}'), coalesce((select max(${quote(column.name)}) from ${quote(table)}), 0) + 1, false)`,
          ),
        );
      }
      console.log(`  ${table.padEnd(22)} ${rows.length}`);
    }
    console.log("Copie terminée.");
  } finally {
    await source.close();
    await target.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error("Échec de la copie :", error instanceof Error ? error.message : error);
  process.exit(1);
});
