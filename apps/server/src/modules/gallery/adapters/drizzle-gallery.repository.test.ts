import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "../../../db/client.js";
import { artifactTags, artifactVersions, artifacts, categories, tags, teams, users } from "../../../db/schema.js";
import { seedReferenceData } from "../../../db/seed.js";
import type { GalleryCriteria } from "../gallery.js";
import { toSearchTerms } from "../search-terms.js";
import { DrizzleGalleryRepository } from "./drizzle-gallery.repository.js";

/**
 * Tests sur un vrai Postgres : la recherche plein texte et les filtres sont en SQL.
 * Lancés si TEST_DATABASE_URL est défini (la CI fournit un Postgres), ignorés sinon.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("DrizzleGalleryRepository (Postgres)", () => {
  const { db, pool } = createDatabase(url ?? "postgres://unused");
  const repo = new DrizzleGalleryRepository(db);
  let authorId = "";
  let teamId = "";
  /** Auteur sans team, qui n'est pas l'auteur des fixtures : il voit les artefacts sans team. */
  const stranger = {
    id: "00000000-0000-4000-8000-000000000000",
    isAdmin: false,
    seesTeamless: true,
    teamIds: [] as string[],
  };

  const criteria = (patch: Partial<GalleryCriteria> = {}): GalleryCriteria => ({
    terms: [],
    tagSlugs: [],
    statuses: ["published"],
    sort: "updated",
    limit: 24,
    offset: 0,
    viewer: stranger,
    ...patch,
  });
  const ids = async (patch: Partial<GalleryCriteria> = {}) =>
    (await repo.search(criteria(patch))).items.map((i) => i.id);

  beforeAll(async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    await db.execute(
      sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public`,
    );
    await migrate(db, { migrationsFolder: path.resolve(here, "../../../db/migrations") });
    await seedReferenceData(db);

    const [author] = await db.insert(users).values({ email: "auteur@example.org", role: "publisher" }).returning();
    authorId = author!.id;
    const cats = Object.fromEntries((await db.select().from(categories)).map((c) => [c.slug, c.id]));
    const tagRows = await db
      .insert(tags)
      .values([
        { slug: "rh", name: "RH" },
        { slug: "kpi", name: "KPI" },
      ])
      .returning();
    const tagId = Object.fromEntries(tagRows.map((t) => [t.slug, t.id]));
    const [team] = await db.insert(teams).values({ slug: "rh-team", name: "RH team" }).returning();
    teamId = team!.id;

    const fixtures = [
      {
        id: "a1",
        title: "Présentation des absences",
        description: "Tableaux de bord RH",
        category: "presentation",
        tags: ["rh", "kpi"],
        type: "html" as const,
        updated: "2026-12-10",
      },
      {
        id: "a2",
        title: "Prototype Atlas",
        description: "Maquette interactive",
        category: "prototypes",
        tags: ["kpi"],
        type: "react" as const,
        updated: "2026-12-12",
      },
      {
        id: "a3",
        title: "Analyse des coûts",
        description: "Présentation budgétaire",
        category: "analyses",
        tags: ["rh"],
        type: "markdown" as const,
        updated: "2026-12-11",
      },
      {
        id: "a4",
        title: "Brouillon secret",
        description: null,
        category: "tech",
        tags: [],
        type: "html" as const,
        updated: "2026-12-13",
        status: "draft" as const,
      },
      {
        id: "a5",
        title: "Bilan réservé RH",
        description: null,
        category: "analyses",
        tags: ["rh"],
        type: "html" as const,
        updated: "2026-12-09",
        team: true,
      },
    ];
    for (const f of fixtures) {
      await db.insert(artifacts).values({
        id: f.id,
        title: f.title,
        description: f.description,
        categoryId: cats[f.category],
        authorId,
        teamId: "team" in f ? teamId : null,
        status: "status" in f ? f.status : "published",
        updatedAt: new Date(f.updated),
      });
      const [v] = await db
        .insert(artifactVersions)
        .values({
          artifactId: f.id,
          number: 1,
          type: f.type,
          sourcePath: `x/${f.id}`,
          sha256: f.id,
          sizeBytes: 1,
          buildStatus: "ok",
          origin: "upload",
          authorId,
        })
        .returning();
      await db
        .update(artifacts)
        .set({ currentVersionId: v!.id })
        .where(sql`${artifacts.id} = ${f.id}`);
      if (f.tags.length)
        await db.insert(artifactTags).values(f.tags.map((t) => ({ artifactId: f.id, tagId: tagId[t]! })));
    }
  });

  afterAll(async () => {
    await pool.end();
  });

  it("trie par date de mise à jour et cache les brouillons", async () => {
    expect(await ids()).toEqual(["a2", "a3", "a1"]);
  });

  it("montre mes brouillons quand je le demande", async () => {
    expect(await ids({ statuses: ["draft", "published"], authorId })).toContain("a4");
  });

  it("cherche par préfixe, sans accents, avec la racine française", async () => {
    expect(await ids({ terms: toSearchTerms("présentation"), sort: "relevance" })).toEqual(["a1", "a3"]);
    expect(await ids({ terms: toSearchTerms("presenta") })).toHaveLength(2);
    expect(await ids({ terms: toSearchTerms("tableau") })).toEqual(["a1"]);
    expect(await ids({ terms: toSearchTerms("maquette atlas") })).toEqual(["a2"]);
    expect(await ids({ terms: toSearchTerms("introuvable") })).toEqual([]);
  });

  it("classe le titre avant la description", async () => {
    // a1 a « présentation » dans le titre (poids A), a3 seulement dans la description (poids B).
    expect((await ids({ terms: ["presentation"], sort: "relevance" }))[0]).toBe("a1");
  });

  it("filtre par catégorie, tags (ET) et type", async () => {
    expect(await ids({ categorySlug: "prototypes" })).toEqual(["a2"]);
    expect(await ids({ tagSlugs: ["rh"] })).toEqual(["a3", "a1"]);
    expect(await ids({ tagSlugs: ["rh", "kpi"] })).toEqual(["a1"]);
    expect(await ids({ type: "markdown" })).toEqual(["a3"]);
  });

  it("renvoie les cartes complètes et le total", async () => {
    const { items, total } = await repo.search(criteria({ limit: 1 }));
    expect(total).toBe(3);
    expect(items[0]).toMatchObject({
      id: "a2",
      type: "react",
      currentVersion: 1,
      category: { slug: "prototypes", name: "Prototypes" },
      tags: [{ slug: "kpi", name: "KPI" }],
      author: { email: "auteur@example.org" },
    });
  });

  it("réserve les artefacts d'une team à ses membres, à leur auteur et aux admins", async () => {
    expect(await ids()).not.toContain("a5");
    expect(await ids({ viewer: { ...stranger, teamIds: [teamId] } })).toEqual(["a2", "a3", "a1", "a5"]);
    expect(await ids({ viewer: { id: authorId, isAdmin: false, seesTeamless: true, teamIds: [] } })).toContain("a5");
    expect(await ids({ viewer: { ...stranger, isAdmin: true } })).toContain("a5");
    const page = await repo.search(criteria({ viewer: { ...stranger, teamIds: [teamId] }, tagSlugs: ["rh"] }));
    expect(page.items.find((i) => i.id === "a5")?.team).toEqual({ slug: "rh-team", name: "RH team" });
    expect((await repo.facets({ ...stranger, teamIds: [teamId] })).total).toBe(4);
  });

  it("ne montre pas les artefacts sans team aux lecteurs", async () => {
    const reader = { ...stranger, seesTeamless: false };
    expect(await ids({ viewer: reader })).toEqual([]);
    expect(await ids({ viewer: { ...reader, teamIds: [teamId] } })).toEqual(["a5"]);
    expect((await repo.facets(reader)).total).toBe(0);
  });

  it("compte les facettes sur le publié", async () => {
    const facets = await repo.facets(stranger);
    expect(facets.total).toBe(3);
    expect(facets.tags).toEqual([
      { slug: "kpi", name: "KPI", count: 2 },
      { slug: "rh", name: "RH", count: 2 },
    ]);
    expect(facets.categories.find((c) => c.slug === "tech")?.count).toBe(0);
    expect(facets.categories.find((c) => c.slug === "prototypes")?.count).toBe(1);
  });
});
