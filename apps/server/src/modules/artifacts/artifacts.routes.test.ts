import type { Role } from "@sharetifact/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestContext, tokenFromUrl } from "../../test/helpers.js";

type Ctx = ReturnType<typeof buildTestContext>;

async function loginAs(ctx: Ctx, email: string, role?: Role): Promise<string> {
  await request(ctx.app).post("/api/auth/magic-link").send({ email }).expect(202);
  const token = tokenFromUrl(ctx.mailer.sent.at(-1)!.url);
  const res = await request(ctx.app).post("/auth/callback").type("form").send({ token }).expect(303);
  const user = (await ctx.users.findByEmail(email))!;
  if (role && role !== user.role) await ctx.users.update(user.id, { role });
  return res.headers["set-cookie"]![0]!.split(";")[0]!;
}

/** Team des lecteurs : sans team, un artefact est interne (Auteurs et admins) et un lecteur ne le voit pas. */
async function readersTeam(ctx: Ctx) {
  return ctx.teamRepository.create({ slug: "lecteurs", name: "Lecteurs" });
}

async function joinTeam(ctx: Ctx, email: string, teamId: string) {
  const user = (await ctx.users.findByEmail(email))!;
  await ctx.teamRepository.setUserTeams(user.id, [teamId]);
}

const PAGE = `<!doctype html><html><body><h1>Tableau de bord</h1><p>Version initiale</p></body></html>`;

function publish(ctx: Ctx, cookie: string, body: Record<string, unknown> = {}) {
  return request(ctx.app)
    .post("/api/artifacts")
    .set("Cookie", cookie)
    .send({
      title: "Tableau RH",
      type: "html",
      content: PAGE,
      category: "tech",
      tags: ["RH", "Pilotage", "rh"],
      ...body,
    });
}

describe("API artefacts", () => {
  it("réserve la publication aux Auteurs", async () => {
    const ctx = buildTestContext();
    const viewer = await loginAs(ctx, "jane@example.org");
    const res = await publish(ctx, viewer).expect(403);
    expect(res.body.error.message).toMatch(/rôle Auteur/);
    await request(ctx.app).post("/api/artifacts").send({}).expect(401);
  });

  it("publie la v1, normalise les tags et sert le rendu dans une sandbox", async () => {
    const ctx = buildTestContext();
    const author = await loginAs(ctx, "auteur@example.org", "publisher");
    const team = await readersTeam(ctx);
    const res = await publish(ctx, author, { team: "lecteurs" }).expect(201);
    const { artifact } = res.body;
    expect(artifact.id).toMatch(/^[2-9a-z]{6}$/);
    expect(artifact).toMatchObject({
      title: "Tableau RH",
      status: "published",
      currentVersion: 1,
      type: "html",
      category: { slug: "tech", name: "TECH" },
      tags: [
        { slug: "rh", name: "RH" },
        { slug: "pilotage", name: "Pilotage" },
      ],
      canEdit: true,
      url: `https://sharetifact.test/a/${artifact.id}`,
      shareUrl: `https://sharetifact.test/r/${artifact.id}`,
    });

    const viewer = await loginAs(ctx, "lecteur@example.org");
    await joinTeam(ctx, "lecteur@example.org", team.id);
    const detail = await request(ctx.app).get(`/api/artifacts/${artifact.id}`).set("Cookie", viewer).expect(200);
    expect(detail.body.artifact.canEdit).toBe(false);

    const render = await request(ctx.app)
      .get(`/api/artifacts/${artifact.id}/versions/1/render`)
      .set("Cookie", viewer)
      .expect(200);
    expect(render.text).toBe(PAGE);
    expect(render.headers["content-security-policy"]).toMatch(/^sandbox allow-scripts/);
    expect(render.headers["content-security-policy"]).not.toMatch(/allow-same-origin/);
    expect(render.headers["cache-control"]).toMatch(/immutable/);
    expect(ctx.audit.events.some((e) => e.action === "artifact.published")).toBe(true);
  });

  it("crée une version par edits, ignore un contenu identique et restaure sans réécrire l'historique", async () => {
    const ctx = buildTestContext();
    const author = await loginAs(ctx, "auteur@example.org", "publisher");
    const { id } = (await publish(ctx, author)).body.artifact;

    const v2 = await request(ctx.app)
      .patch(`/api/artifacts/${id}`)
      .set("Cookie", author)
      .send({ edits: [{ old: "Version initiale", new: "Version 2" }], note: "Libellé" })
      .expect(200);
    expect(v2.body).toMatchObject({ versionCreated: true, artifact: { currentVersion: 2 } });

    const same = await request(ctx.app)
      .patch(`/api/artifacts/${id}`)
      .set("Cookie", author)
      .send({ content: PAGE.replace("Version initiale", "Version 2"), title: "Nouveau titre" })
      .expect(200);
    expect(same.body).toMatchObject({ versionCreated: false, artifact: { currentVersion: 2, title: "Nouveau titre" } });

    const restored = await request(ctx.app)
      .post(`/api/artifacts/${id}/versions/1/restore`)
      .set("Cookie", author)
      .send({})
      .expect(200);
    expect(restored.body).toMatchObject({ versionCreated: true, artifact: { currentVersion: 3 } });

    const versions = (await request(ctx.app).get(`/api/artifacts/${id}/versions`).set("Cookie", author).expect(200))
      .body.versions;
    expect(
      versions.map((v: { number: number; origin: string; isCurrent: boolean }) => [v.number, v.origin, v.isCurrent]),
    ).toEqual([
      [3, "restore", true],
      [2, "upload", false],
      [1, "upload", false],
    ]);
    expect(versions[0].sha256).toBe(versions[2].sha256);

    const source = await request(ctx.app)
      .get(`/api/artifacts/${id}/versions/2/source`)
      .set("Cookie", author)
      .expect(200);
    expect(source.body.source).toContain("Version 2");
    const current = await request(ctx.app).get(`/api/artifacts/${id}/render`).set("Cookie", author).expect(200);
    expect(current.text).toBe(PAGE);
  });

  it("renvoie une erreur claire et ne publie rien si la compilation ou les edits échouent", async () => {
    const ctx = buildTestContext();
    const author = await loginAs(ctx, "auteur@example.org", "publisher");
    const failed = await publish(ctx, author, {
      type: "react",
      content: `import { motion } from "framer-motion";\nexport default () => <motion.div />;`,
    }).expect(422);
    expect(failed.body.error.code).toBe("build_failed");
    expect(failed.body.error.details[0]).toMatch(/framer-motion/);
    expect(ctx.content.objects.size).toBe(0);

    const { id } = (await publish(ctx, author)).body.artifact;
    const edit = await request(ctx.app)
      .patch(`/api/artifacts/${id}`)
      .set("Cookie", author)
      .send({
        edits: [
          { old: "absent", new: "x" },
          { old: "<p>", new: "<p class='a'>" },
        ],
      })
      .expect(422);
    expect(edit.body.error.code).toBe("edit_failed");
    expect(edit.body.error.details).toHaveLength(1);
    expect(edit.body.error.details[0]).toMatch(/^Edit 1 : texte à remplacer introuvable/);

    await publish(ctx, author, { category: "inconnue" }).expect(400);
    await request(ctx.app)
      .patch(`/api/artifacts/${id}`)
      .set("Cookie", author)
      .send({ content: "a", edits: [] })
      .expect(400);
  });

  it("réserve la modification à l'auteur et cache les brouillons aux autres", async () => {
    const ctx = buildTestContext({ adminEmails: ["boss@example.org"] });
    const author = await loginAs(ctx, "auteur@example.org", "publisher");
    const other = await loginAs(ctx, "autre@example.org", "publisher");
    const admin = await loginAs(ctx, "boss@example.org");
    const { id } = (await publish(ctx, author, { status: "draft" })).body.artifact;

    await request(ctx.app).get(`/api/artifacts/${id}`).set("Cookie", other).expect(404);
    await request(ctx.app).get(`/api/artifacts/${id}/render`).set("Cookie", other).expect(404);
    await request(ctx.app)
      .post(`/api/artifacts/${id}/status`)
      .set("Cookie", author)
      .send({ status: "published" })
      .expect(200);
    await request(ctx.app).patch(`/api/artifacts/${id}`).set("Cookie", other).send({ title: "Piratage" }).expect(403);
    await request(ctx.app).patch(`/api/artifacts/${id}`).set("Cookie", admin).send({ title: "Corrigé" }).expect(200);
    expect(ctx.audit.events.map((e) => e.action)).toContain("artifact.status_changed");
  });
  it("sert le lien de partage en pleine page, après connexion si besoin", async () => {
    const ctx = buildTestContext();
    const author = await loginAs(ctx, "auteur@example.org", "publisher");
    const team = await readersTeam(ctx);
    const { artifact } = (await publish(ctx, author, { team: "lecteurs" }).expect(201)).body;

    // Sans session : connexion, puis retour sur le lien de partage.
    const anon = await request(ctx.app).get(`/r/${artifact.id}`).expect(303);
    expect(anon.headers.location).toBe(`/login?next=${encodeURIComponent(`/r/${artifact.id}`)}`);
    await request(ctx.app)
      .post("/api/auth/magic-link")
      .send({ email: "lecteur@example.org", redirectTo: `/r/${artifact.id}` })
      .expect(202);
    const token = tokenFromUrl(ctx.mailer.sent.at(-1)!.url);
    const login = await request(ctx.app).post("/auth/callback").type("form").send({ token }).expect(303);
    expect(login.headers.location).toBe(`/r/${artifact.id}`);
    const viewer = login.headers["set-cookie"]![0]!.split(";")[0]!;
    await joinTeam(ctx, "lecteur@example.org", team.id);

    const page = await request(ctx.app).get(`/r/${artifact.id}`).set("Cookie", viewer).expect(200);
    expect(page.text).toBe(PAGE);
    expect(page.headers["content-security-policy"]).toMatch(/^sandbox allow-scripts/);
    expect(page.headers["cache-control"]).toBe("private, no-cache");

    // Artefact inconnu : la page lecteur affiche le message.
    const missing = await request(ctx.app).get("/r/zzzzzz").set("Cookie", viewer).expect(303);
    expect(missing.headers.location).toBe("/a/zzzzzz");
  });

  it("renvoie vers la connexion un lien de rendu ouvert sans session, puis ramène sur l'artefact", async () => {
    const ctx = buildTestContext();
    const author = await loginAs(ctx, "auteur@example.org", "publisher");
    const team = await readersTeam(ctx);
    const { artifact } = (await publish(ctx, author, { team: "lecteurs" }).expect(201)).body;
    const id: string = artifact.id;
    const versionUrl = `/api/artifacts/${id}/versions/1/render`;

    // Adresse copiée depuis la barre d'adresse, ouverte par un collègue non connecté.
    const latest = await request(ctx.app)
      .get(`/api/artifacts/${id}/render`)
      .set("Sec-Fetch-Dest", "document")
      .expect(303);
    expect(latest.headers.location).toBe(`/login?next=${encodeURIComponent(`/r/${id}`)}`);
    const version = await request(ctx.app).get(versionUrl).set("Sec-Fetch-Dest", "document").expect(303);
    expect(version.headers.location).toBe(`/login?next=${encodeURIComponent(versionUrl)}`);
    // Navigateur sans Sec-Fetch-Dest : on se fie à Accept.
    await request(ctx.app).get(versionUrl).set("Accept", "text/html,*/*").expect(303);

    // Iframe ou appel fetch sans session : toujours 401.
    await request(ctx.app).get(versionUrl).set("Sec-Fetch-Dest", "iframe").expect(401);
    await request(ctx.app).get(versionUrl).set("Accept", "application/json").expect(401);

    // Le lien magique ramène sur la version demandée, qui s'affiche.
    await request(ctx.app)
      .post("/api/auth/magic-link")
      .send({ email: "lecteur@example.org", redirectTo: versionUrl })
      .expect(202);
    const token = tokenFromUrl(ctx.mailer.sent.at(-1)!.url);
    const login = await request(ctx.app).post("/auth/callback").type("form").send({ token }).expect(303);
    expect(login.headers.location).toBe(versionUrl);
    const viewer = login.headers["set-cookie"]![0]!.split(";")[0]!;
    await joinTeam(ctx, "lecteur@example.org", team.id);
    const page = await request(ctx.app)
      .get(versionUrl)
      .set("Cookie", viewer)
      .set("Sec-Fetch-Dest", "document")
      .expect(200);
    expect(page.text).toBe(PAGE);
  });
});
