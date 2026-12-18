import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestContext, tokenFromUrl } from "./test/helpers.js";

async function login(ctx: ReturnType<typeof buildTestContext>, email: string) {
  await request(ctx.app).post("/api/auth/magic-link").send({ email }).expect(202);
  const token = tokenFromUrl(ctx.mailer.sent.at(-1)!.url);
  const res = await request(ctx.app).post("/auth/callback").type("form").send({ token }).expect(303);
  const cookie = res.headers["set-cookie"]![0]!.split(";")[0]!;
  return { cookie, res };
}

describe("HTTP", () => {
  it("expose /health sans authentification", async () => {
    const { app } = buildTestContext();
    await request(app).get("/health").expect(200, { ok: true });
  });

  it("répond 202 que l'adresse soit autorisée ou non", async () => {
    const ctx = buildTestContext();
    await request(ctx.app).post("/api/auth/magic-link").send({ email: "x@gmail.com" }).expect(202);
    await request(ctx.app).post("/api/auth/magic-link").send({ email: "x@example.org" }).expect(202);
    expect(ctx.mailer.sent.map((m) => m.to)).toEqual(["x@example.org"]);
  });

  it("rejette un email invalide et une redirection externe", async () => {
    const { app } = buildTestContext();
    await request(app).post("/api/auth/magic-link").send({ email: "nope" }).expect(400);
    await request(app)
      .post("/api/auth/magic-link")
      .send({ email: "x@example.org", redirectTo: "//evil.com" })
      .expect(400);
  });

  it("connecte via le lien, pose un cookie HttpOnly et renvoie /api/me", async () => {
    const ctx = buildTestContext();
    const { cookie, res } = await login(ctx, "jane@example.org");
    expect(res.headers.location).toBe("/");
    expect(res.headers["set-cookie"]![0]).toMatch(/HttpOnly/);

    const me = await request(ctx.app).get("/api/me").set("Cookie", cookie).expect(200);
    expect(me.body.user).toMatchObject({ email: "jane@example.org", role: "viewer" });
  });

  it("redirige vers /login avec une erreur si le lien est invalide", async () => {
    const { app } = buildTestContext();
    const res = await request(app).post("/auth/callback").type("form").send({ token: "bidon" }).expect(303);
    expect(res.headers.location).toBe("/login?error=invalid_link");
  });

  it("n'utilise pas le lien magique sur un GET (pré-chargement des messageries)", async () => {
    const ctx = buildTestContext();
    await request(ctx.app).post("/api/auth/magic-link").send({ email: "jane@example.org" }).expect(202);
    const token = tokenFromUrl(ctx.mailer.sent.at(-1)!.url);
    // Deux ouvertures (scanner puis utilisateur) : page de confirmation, sans cookie.
    for (let i = 0; i < 2; i++) {
      const page = await request(ctx.app).get(`/auth/callback?token=${token}`).expect(200);
      expect(page.headers["set-cookie"]).toBeUndefined();
      expect(page.headers["cache-control"]).toBe("no-store");
      expect(page.text).toContain('action="/auth/callback"');
      expect(page.text).toContain(`value="${token}"`);
    }
    const res = await request(ctx.app).post("/auth/callback").type("form").send({ token }).expect(303);
    expect(res.headers["set-cookie"]![0]).toMatch(/^sharetifact_session=/);
    // Le lien reste à usage unique.
    const again = await request(ctx.app).post("/auth/callback").type("form").send({ token }).expect(303);
    expect(again.headers.location).toBe("/login?error=invalid_link");
  });

  it("ramène sur l'artefact partagé après connexion, et le garde si le lien est déjà utilisé", async () => {
    const ctx = buildTestContext();
    await request(ctx.app)
      .post("/api/auth/magic-link")
      .send({ email: "jane@example.org", redirectTo: "/a/xyz?v=2" })
      .expect(202);
    const token = tokenFromUrl(ctx.mailer.sent.at(-1)!.url);
    const res = await request(ctx.app).post("/auth/callback").type("form").send({ token }).expect(303);
    expect(res.headers.location).toBe("/a/xyz?v=2");
    const again = await request(ctx.app).post("/auth/callback").type("form").send({ token }).expect(303);
    expect(again.headers.location).toBe(`/login?error=invalid_link&next=${encodeURIComponent("/a/xyz?v=2")}`);
  });

  it("renvoie vers /login si le GET n'a pas de jeton", async () => {
    const { app } = buildTestContext();
    const res = await request(app).get("/auth/callback").expect(303);
    expect(res.headers.location).toBe("/login?error=invalid_link");
  });

  it("protège /api/me et /api/categories", async () => {
    const { app } = buildTestContext();
    await request(app).get("/api/me").expect(401);
    await request(app).get("/api/categories").expect(401);
  });

  it("liste les catégories une fois connecté", async () => {
    const ctx = buildTestContext();
    const { cookie } = await login(ctx, "jane@example.org");
    const res = await request(ctx.app).get("/api/categories").set("Cookie", cookie).expect(200);
    expect(res.body.categories.map((c: { slug: string }) => c.slug)).toEqual(["produit", "tech"]);
  });

  it("réserve la gestion des rôles aux admins et trace le changement", async () => {
    const ctx = buildTestContext({ adminEmails: ["boss@example.org"] });
    const viewer = await login(ctx, "jane@example.org");
    const admin = await login(ctx, "boss@example.org");
    const jane = (await ctx.users.findByEmail("jane@example.org"))!;

    await request(ctx.app)
      .patch(`/api/admin/users/${jane.id}/role`)
      .set("Cookie", viewer.cookie)
      .send({ role: "publisher" })
      .expect(403);

    const res = await request(ctx.app)
      .patch(`/api/admin/users/${jane.id}/role`)
      .set("Cookie", admin.cookie)
      .send({ role: "publisher" })
      .expect(200);
    expect(res.body.user.role).toBe("publisher");
    expect(ctx.audit.events.some((e) => e.action === "user.role_changed")).toBe(true);
  });

  it("déconnecte et invalide le cookie", async () => {
    const ctx = buildTestContext();
    const { cookie } = await login(ctx, "jane@example.org");
    await request(ctx.app).post("/api/auth/logout").set("Cookie", cookie).expect(204);
    await request(ctx.app).get("/api/me").set("Cookie", cookie).expect(401);
  });

  it("renvoie 404 JSON pour une route API inconnue", async () => {
    const { app } = buildTestContext();
    const res = await request(app).get("/api/nope").expect(404);
    expect(res.body.error.code).toBe("not_found");
  });
});
