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

async function setup() {
  const ctx = buildTestContext();
  const admin = await loginAs(ctx, "admin@example.org", "admin");
  const author = await loginAs(ctx, "auteur@example.org", "publisher");
  const member = await loginAs(ctx, "membre@example.org");
  const outsider = await loginAs(ctx, "autre@example.org");
  const colleague = await loginAs(ctx, "collegue@example.org", "publisher");
  const team = (await request(ctx.app).post("/api/admin/teams").set("Cookie", admin).send({ name: "Équipe RH" })).body
    .team as { id: string; slug: string };
  const memberId = (await ctx.users.findByEmail("membre@example.org"))!.id;
  await request(ctx.app)
    .put(`/api/admin/users/${memberId}/teams`)
    .set("Cookie", admin)
    .send({ teams: [team.id] })
    .expect(200);
  return { ctx, admin, author, member, outsider, colleague, team, memberId };
}

const publish = (ctx: Ctx, cookie: string, body: Record<string, unknown> = {}) =>
  request(ctx.app)
    .post("/api/artifacts")
    .set("Cookie", cookie)
    .send({ title: "Bilan RH", type: "html", content: "<p>Bilan</p>", ...body });

describe("Teams : administration", () => {
  it("réserve la gestion des teams aux admins", async () => {
    const { ctx, author, team, memberId } = await setup();
    await request(ctx.app).post("/api/admin/teams").set("Cookie", author).send({ name: "X" }).expect(403);
    await request(ctx.app).delete(`/api/admin/teams/${team.id}`).set("Cookie", author).expect(403);
    await request(ctx.app)
      .put(`/api/admin/users/${memberId}/teams`)
      .set("Cookie", author)
      .send({ teams: [] })
      .expect(403);
  });

  it("crée une team, refuse les doublons et les noms réservés", async () => {
    const { ctx, admin, team } = await setup();
    expect(team.slug).toBe("equipe-rh");
    await request(ctx.app).post("/api/admin/teams").set("Cookie", admin).send({ name: "equipe rh" }).expect(409);
    await request(ctx.app).post("/api/admin/teams").set("Cookie", admin).send({ name: "Tout le monde" }).expect(400);
    await request(ctx.app).post("/api/admin/teams").set("Cookie", admin).send({ name: "  " }).expect(400);
  });

  it("affecte des membres, visibles dans la liste des utilisateurs et dans /me", async () => {
    const { ctx, admin, member } = await setup();
    const users = (await request(ctx.app).get("/api/admin/users").set("Cookie", admin).expect(200)).body.users;
    expect(users.find((u: { email: string }) => u.email === "membre@example.org").teams).toEqual([
      { slug: "equipe-rh", name: "Équipe RH" },
    ]);
    expect(users.find((u: { email: string }) => u.email === "autre@example.org").teams).toEqual([]);
    const me = (await request(ctx.app).get("/api/me").set("Cookie", member).expect(200)).body.user;
    expect(me.teams).toEqual([{ slug: "equipe-rh", name: "Équipe RH" }]);
    const teams = (await request(ctx.app).get("/api/teams").set("Cookie", member).expect(200)).body.teams;
    expect(teams).toMatchObject([{ slug: "equipe-rh", memberCount: 1, artifactCount: 0 }]);
  });

  it("refuse de supprimer une team encore liée à des artefacts", async () => {
    const { ctx, admin, author, team } = await setup();
    const id = (await publish(ctx, author, { team: "equipe-rh" }).expect(201)).body.artifact.id;
    const refused = await request(ctx.app).delete(`/api/admin/teams/${team.id}`).set("Cookie", admin).expect(409);
    expect(refused.body.error.message).toMatch(/encore 1 artefact/);
    await request(ctx.app).patch(`/api/artifacts/${id}`).set("Cookie", admin).send({ team: null }).expect(200);
    await request(ctx.app).delete(`/api/admin/teams/${team.id}`).set("Cookie", admin).expect(204);
    expect((await request(ctx.app).get("/api/teams").set("Cookie", admin)).body.teams).toEqual([]);
  });
});

describe("Teams : visibilité des artefacts", () => {
  it("est interne sans team (Auteurs et admins), et réservée aux membres avec une team", async () => {
    const { ctx, author, member, outsider, colleague, admin } = await setup();
    const internal = (await publish(ctx, author).expect(201)).body.artifact;
    expect(internal.team).toBeNull();
    const restricted = (await publish(ctx, author, { team: "Équipe RH" }).expect(201)).body.artifact;
    expect(restricted.team).toEqual({ slug: "equipe-rh", name: "Équipe RH" });

    for (const cookie of [colleague, admin]) {
      await request(ctx.app).get(`/api/artifacts/${internal.id}`).set("Cookie", cookie).expect(200);
    }
    for (const cookie of [outsider, member]) {
      await request(ctx.app).get(`/api/artifacts/${internal.id}`).set("Cookie", cookie).expect(404);
      await request(ctx.app).get(`/api/artifacts/${internal.id}/render`).set("Cookie", cookie).expect(404);
      const listed = await request(ctx.app).get("/api/artifacts").set("Cookie", cookie).expect(200);
      expect(listed.body.items.map((a: { id: string }) => a.id)).not.toContain(internal.id);
    }
    await request(ctx.app).get(`/api/artifacts/${restricted.id}`).set("Cookie", outsider).expect(404);
    await request(ctx.app).get(`/api/artifacts/${restricted.id}`).set("Cookie", colleague).expect(404);
    await request(ctx.app).get(`/api/artifacts/${restricted.id}/render`).set("Cookie", outsider).expect(404);
    for (const cookie of [member, author, admin]) {
      await request(ctx.app).get(`/api/artifacts/${restricted.id}`).set("Cookie", cookie).expect(200);
    }
  });

  it("refuse une team inconnue en listant les teams existantes", async () => {
    const { ctx, author } = await setup();
    const res = await publish(ctx, author, { team: "finance" }).expect(400);
    expect(res.body.error.message).toMatch(/Team inconnue : « finance »\. Teams : equipe-rh/);
  });

  it("laisse l'admin passer un artefact d'une team à « interne » et inversement", async () => {
    const { ctx, author, admin, colleague } = await setup();
    const id = (await publish(ctx, author).expect(201)).body.artifact.id;
    const toTeam = await request(ctx.app)
      .patch(`/api/artifacts/${id}`)
      .set("Cookie", admin)
      .send({ team: "equipe-rh" })
      .expect(200);
    expect(toTeam.body).toMatchObject({ versionCreated: false, artifact: { team: { slug: "equipe-rh" } } });
    await request(ctx.app).get(`/api/artifacts/${id}`).set("Cookie", colleague).expect(404);
    await request(ctx.app).patch(`/api/artifacts/${id}`).set("Cookie", admin).send({ team: null }).expect(200);
    await request(ctx.app).get(`/api/artifacts/${id}`).set("Cookie", colleague).expect(200);
    expect(ctx.audit.events.map((e) => e.action)).toContain("artifact.metadata_updated");
  });
});
