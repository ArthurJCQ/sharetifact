import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDatabase } from "./client.js";
import { seedReferenceData } from "./seed.js";

/**
 * Applique les migrations puis les données de référence.
 * Lancé avant chaque démarrage (service migrate de docker-compose.prod.yml).
 */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquant");
  const here = path.dirname(fileURLToPath(import.meta.url));
  const migrationsFolder = process.env.MIGRATIONS_DIR ?? path.join(here, "migrations");

  const { db, pool } = createDatabase(url);
  try {
    await migrate(db, { migrationsFolder });
    await seedReferenceData(db);
    console.log("Migrations et données de référence appliquées.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
