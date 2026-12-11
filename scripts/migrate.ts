try { process.loadEnvFile?.(); } catch { /* pas de fichier .env */ }
/**
 * Applique les migrations SQL sur DATABASE_URL (lancé au build Vercel, avant `next build`).
 * Sans DATABASE_URL, ne fait rien : l'application migrera PGlite elle-même au démarrage.
 */
import { openDatabase } from "../src/server/db";

async function main() {
  if (!process.env.DATABASE_URL) {
    console.log("[migrate] DATABASE_URL absent : migrations ignorées.");
    return;
  }
  // Le build Vercel a aussi VERCEL=1 : on force la migration (les fonctions, elles, la sautent).
  process.env.DB_FORCE_MIGRATE = "1";
  const handle = await openDatabase({ url: process.env.DATABASE_URL });
  await handle.close();
  console.log("[migrate] Base à jour.");
}

main().catch((error) => {
  console.error("[migrate] Échec :", error);
  process.exit(1);
});
