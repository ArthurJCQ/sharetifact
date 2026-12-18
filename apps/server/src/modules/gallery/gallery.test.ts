import type { GalleryPageDto } from "@sharetifact/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestContext, loginAs } from "../../test/helpers.js";
import type { MemoryGalleryEntry } from "./adapters/memory-gallery.repository.js";
import { toSearchTerms } from "./search-terms.js";

function entry(id: string, patch: Partial<MemoryGalleryEntry> = {}): MemoryGalleryEntry {
  return {
    id,
    title: `Artefact ${id}`,
    description: null,
    status: "published",
    type: "html",
    category: { slug: "produit", name: "Produit" },
    tags: [],
    team: null,
    author: { email: "someone@example.org", name: null },
    authorId: "other",
    currentVersion: 1,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...patch,
  };
}

/** Connecte jane en Auteur : elle voit les artefacts sans team (internes), comme ses collègues. */
async function setup(entries: MemoryGalleryEntry[]) {
  const ctx = buildTestContext({ galleryEntries: entries });
  const { cookie, user } = await loginAs(ctx, "jane@example.org");
  await ctx.users.update(user.id, { role: "publisher" });
  const list = async (query = "") =>
    (await request(ctx.app).get(`/api/artifacts${query}`).set("Cookie", cookie).expect(200)).body as GalleryPageDto;
  return { ctx, cookie, user, list };
}

describe("toSearchTerms", () => {
  it("normalise accents et ponctuation", () => {
    expect(toSearchTerms("  Présentation, Atlas-2026 ! ")).toEqual(["presentation", "atlas", "2026"]);
    expect(toSearchTerms("")).toEqual([]);
    expect(toSearchTerms("&|!:*")).toEqual([]);
  });
});

describe("GET /api/artifacts", () => {
  it("exige une session", async () => {
    const { app } = buildTestContext();
    await request(app).get("/api/artifacts").expect(401);
  });

  it("ne montre que le publié, jamais les brouillons des autres ni les archives", async () => {
    const { list } = await setup([entry("a"), entry("b", { status: "draft" }), entry("c", { status: "archived" })]);
    const page = await list();
    expect(page.items.map((i) => i.id)).toEqual(["a"]);
    expect(page.total).toBe(1);
  });

  it("filtre par catégorie, par type et par tags (ET)", async () => {
    const rh = { slug: "rh", name: "RH" };
    const kpi = { slug: "kpi", name: "KPI" };
    const { list } = await setup([
      entry("a", { tags: [rh, kpi] }),
      entry("b", { tags: [rh] }),
      entry("c", { category: { slug: "tech", name: "TECH" }, tags: [rh, kpi], type: "react" }),
    ]);
    expect((await list("?category=produit")).items.map((i) => i.id).sort()).toEqual(["a", "b"]);
    expect((await list("?tags=rh,kpi")).items.map((i) => i.id).sort()).toEqual(["a", "c"]);
    expect((await list("?tags=rh,kpi&category=produit")).items.map((i) => i.id)).toEqual(["a"]);
    expect((await list("?type=react")).items.map((i) => i.id)).toEqual(["c"]);
  });

  it("cherche sans tenir compte des accents", async () => {
    const { list } = await setup([entry("a", { title: "Présentation Atlas" }), entry("b", { title: "Tableau RH" })]);
    expect((await list("?q=presentation")).items.map((i) => i.id)).toEqual(["a"]);
  });

  it("« mes artefacts » ajoute mes brouillons et exclut ceux des autres", async () => {
    const ctx = buildTestContext();
    const { cookie, user } = await loginAs(ctx, "jane@example.org");
    ctx.gallery.entries.push(
      entry("mine-draft", { status: "draft", authorId: user.id }),
      entry("mine", { authorId: user.id }),
      entry("other"),
    );
    const res = await request(ctx.app).get("/api/artifacts?mine=1").set("Cookie", cookie).expect(200);
    expect(res.body.items.map((i: { id: string }) => i.id).sort()).toEqual(["mine", "mine-draft"]);
  });

  it("ne montre les artefacts d'une team qu'à ses membres, et ceux sans team qu'aux Auteurs", async () => {
    const ctx = buildTestContext();
    const { cookie, user } = await loginAs(ctx, "jane@example.org");
    const team = await ctx.teamRepository.create({ slug: "rh", name: "RH" });
    ctx.gallery.entries.push(entry("internal"), entry("rh", { teamId: team.id, team: { slug: "rh", name: "RH" } }));
    const ids = async () =>
      (await request(ctx.app).get("/api/artifacts").set("Cookie", cookie).expect(200)).body.items.map(
        (i: { id: string }) => i.id,
      );
    // Lectrice sans team : rien.
    expect(await ids()).toEqual([]);
    expect((await request(ctx.app).get("/api/gallery/facets").set("Cookie", cookie)).body.total).toBe(0);
    // Membre de la team : seulement les artefacts de la team.
    await ctx.teamRepository.setUserTeams(user.id, [team.id]);
    expect(await ids()).toEqual(["rh"]);
    // Auteure : les artefacts internes en plus.
    await ctx.users.update(user.id, { role: "publisher" });
    expect((await ids()).sort()).toEqual(["internal", "rh"]);
  });

  it("trie et pagine par 24", async () => {
    const entries = Array.from({ length: 30 }, (_, i) =>
      entry(`a${String(i).padStart(2, "0")}`, { updatedAt: `2026-12-${String(i + 1).padStart(2, "0")}T00:00:00.000Z` }),
    );
    const { list } = await setup(entries);
    const first = await list();
    expect(first.items).toHaveLength(24);
    expect(first.items[0]!.id).toBe("a29");
    expect(first.total).toBe(30);
    const second = await list("?page=2");
    expect(second.items.map((i) => i.id)).toEqual(["a05", "a04", "a03", "a02", "a01", "a00"]);
    expect((await list("?sort=title")).items[0]!.id).toBe("a00");
  });

  it("rejette des paramètres invalides", async () => {
    const { ctx, cookie } = await setup([]);
    await request(ctx.app).get("/api/artifacts?sort=nope").set("Cookie", cookie).expect(400);
    await request(ctx.app).get("/api/artifacts?tags=pas%20bon").set("Cookie", cookie).expect(400);
    await request(ctx.app).get("/api/artifacts?page=0").set("Cookie", cookie).expect(400);
  });
});

describe("GET /api/gallery/facets", () => {
  it("compte les artefacts publiés par catégorie et par tag", async () => {
    const rh = { slug: "rh", name: "RH" };
    const { ctx, cookie } = await setup([
      entry("a", { tags: [rh] }),
      entry("b", { tags: [rh], status: "draft" }),
      entry("c", { category: { slug: "tech", name: "TECH" } }),
    ]);
    const res = await request(ctx.app).get("/api/gallery/facets").set("Cookie", cookie).expect(200);
    expect(res.body).toEqual({
      categories: [
        { slug: "produit", name: "Produit", count: 1 },
        { slug: "tech", name: "TECH", count: 1 },
      ],
      tags: [{ slug: "rh", name: "RH", count: 1 }],
      total: 2,
    });
  });
});
