import { eq } from "drizzle-orm";
import { createDatabase } from "./client.js";
import { artifactTags, artifactVersions, artifacts, categories, tags, users } from "./schema.js";
import { seedReferenceData } from "./seed.js";

/**
 * Remplit la galerie avec des artefacts fictifs, pour le développement local uniquement.
 * Les versions n'ont pas de contenu dans le stockage : la galerie s'affiche, pas le rendu.
 *
 *   npm run db:seed-demo --workspace @sharetifact/server
 */
const DEMO = [
  {
    title: "Tableau de bord des absences",
    description: "Suivi mensuel des absences par service, avec comparaison N-1.",
    category: "analyses",
    tags: ["RH", "KPI", "Tableau de bord"],
    type: "react",
  },
  {
    title: "Présentation Atlas T1",
    description: "Support de la revue trimestrielle du programme Atlas.",
    category: "presentation",
    tags: ["Atlas", "Revue"],
    type: "html",
  },
  {
    title: "Prototype parcours adhésion",
    description: "Maquette cliquable du nouveau parcours d'adhésion en ligne.",
    category: "prototypes",
    tags: ["UX", "Adhésion"],
    type: "react",
  },
  {
    title: "Architecture Produit",
    description: "Schéma des briques Produit : BFF, front, services du SI.",
    category: "produit",
    tags: ["Architecture"],
    type: "mermaid",
  },
  {
    title: "Notes de cadrage TECH",
    description: "Principes techniques et choix d'outillage de l'équipe.",
    category: "tech",
    tags: ["Cadrage"],
    type: "markdown",
  },
  {
    title: "Simulateur de cotisations",
    description: "Estimation des cotisations selon la formule et la tranche d'âge.",
    category: "prototypes",
    tags: ["Simulateur", "Adhésion"],
    type: "react",
  },
  {
    title: "Carte des agences",
    description: "Répartition géographique des agences et de leur fréquentation.",
    category: "analyses",
    tags: ["Carto", "KPI"],
    type: "html",
  },
  { title: "Logo du programme", description: null, category: "prototypes", tags: ["Identité"], type: "svg" },
  {
    title: "Roadmap Produit 2027",
    description: "Jalons et lots prévus pour l'année.",
    category: "produit",
    tags: ["Roadmap", "Revue"],
    type: "html",
  },
  {
    title: "Analyse des réclamations",
    description: "Motifs de réclamation les plus fréquents et délais de traitement.",
    category: "analyses",
    tags: ["Qualité", "KPI", "Tableau de bord"],
    type: "react",
  },
  {
    title: "Kit de démarrage front",
    description: "Guide pour démarrer un nouveau front avec le design system.",
    category: "tech",
    tags: ["Design system", "Cadrage"],
    type: "markdown",
  },
  {
    title: "Atelier idéation Atlas",
    description: "Restitution de l'atelier du 3 décembre.",
    category: "prototypes",
    tags: ["Atlas", "Atelier"],
    type: "html",
  },
] as const;

const slugify = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusé en production");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquant");
  const { db, pool } = createDatabase(url);
  try {
    await seedReferenceData(db);
    const [author] = await db
      .insert(users)
      .values({ email: "demo.auteur@example.com", name: "Camille Démo", role: "publisher" })
      .onConflictDoUpdate({ target: users.email, set: { role: "publisher" } })
      .returning();
    const categoryIds = Object.fromEntries((await db.select().from(categories)).map((c) => [c.slug, c.id]));

    for (const [i, item] of DEMO.entries()) {
      const id = `demo${String(i + 1).padStart(2, "0")}`;
      await db.delete(artifacts).where(eq(artifacts.id, id));
      const daysAgo = i * 3;
      const updatedAt = new Date(Date.now() - daysAgo * 86_400_000);
      await db.insert(artifacts).values({
        id,
        title: item.title,
        description: item.description,
        categoryId: categoryIds[item.category],
        authorId: author!.id,
        status: "published",
        createdAt: new Date(updatedAt.getTime() - (i % 3) * 5 * 86_400_000),
        updatedAt,
      });
      const versionCount = (i % 3) + 1;
      let currentId = "";
      for (let n = 1; n <= versionCount; n++) {
        const [v] = await db
          .insert(artifactVersions)
          .values({
            artifactId: id,
            number: n,
            type: item.type,
            sourcePath: `demo/${id}/${n}`,
            sha256: `${id}-${n}`,
            sizeBytes: 1000,
            buildStatus: "ok",
            origin: n === 1 ? "upload" : "mcp",
            authorId: author!.id,
          })
          .returning();
        currentId = v!.id;
      }
      await db.update(artifacts).set({ currentVersionId: currentId }).where(eq(artifacts.id, id));
      for (const name of item.tags) {
        const [tag] = await db
          .insert(tags)
          .values({ slug: slugify(name), name })
          .onConflictDoUpdate({ target: tags.slug, set: { name } })
          .returning();
        await db.insert(artifactTags).values({ artifactId: id, tagId: tag!.id }).onConflictDoNothing();
      }
    }
    console.log(`${DEMO.length} artefacts de démonstration créés.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
