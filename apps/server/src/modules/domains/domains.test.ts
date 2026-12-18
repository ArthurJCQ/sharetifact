import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { buildTestContext, loginAs } from "../../test/helpers.js";

type Ctx = ReturnType<typeof buildTestContext>;

async function setup(opts: { adminEmails?: string[] } = {}) {
  const ctx = buildTestContext(opts);
  const { cookie: admin, user } = await loginAs(ctx, "admin@example.org");
  await ctx.users.update(user.id, { role: "admin" });
  const team = (await request(ctx.app).post("/api/admin/teams").set("Cookie", admin).send({ name: "Acme" }).expect(201))
    .body.team as { id: string; slug: string };
  return { ctx, admin, team };
}

const teamsOf = async (ctx: Ctx, email: string) =>
  ctx.teamRepository.teamIdsOf((await ctx.users.findByEmail(email))!.id);

const requestLink = (ctx: Ctx, email: string) =>
  request(ctx.app).post("/api/auth/magic-link").send({ email }).expect(202);

describe("Allowed domains: administration", () => {
  it("is reserved to admins", async () => {
    const { ctx } = await setup();
    const { cookie } = await loginAs(ctx, "jane@example.com");
    await request(ctx.app).get("/api/admin/domains").set("Cookie", cookie).expect(403);
    await request(ctx.app).post("/api/admin/domains").set("Cookie", cookie).send({ domain: "acme.io" }).expect(403);
    await request(ctx.app).delete("/api/admin/domains/example.com").set("Cookie", cookie).expect(403);
  });

  it("lists domains with their team and user count", async () => {
    const { ctx, admin } = await setup();
    const res = await request(ctx.app).get("/api/admin/domains").set("Cookie", admin).expect(200);
    expect(res.body.domains).toEqual([
      { domain: "example.com", team: null, userCount: 0 },
      { domain: "example.org", team: null, userCount: 1 },
    ]);
  });

  it("adds a domain, normalised, which can then sign in", async () => {
    const { ctx, admin } = await setup();
    await requestLink(ctx, "bob@acme.io");
    expect(ctx.mailer.sent.at(-1)!.to).not.toBe("bob@acme.io");

    const res = await request(ctx.app)
      .post("/api/admin/domains")
      .set("Cookie", admin)
      .send({ domain: " @ACME.io " })
      .expect(201);
    expect(res.body).toEqual({ domain: { domain: "acme.io", team: null, userCount: 0 }, addedToTeam: 0 });

    await requestLink(ctx, "bob@acme.io");
    expect(ctx.mailer.sent.at(-1)!.to).toBe("bob@acme.io");
  });

  it("refuses duplicates, invalid domains and unknown teams", async () => {
    const { ctx, admin } = await setup();
    const post = (body: object) => request(ctx.app).post("/api/admin/domains").set("Cookie", admin).send(body);
    await post({ domain: "example.com" }).expect(409);
    await post({ domain: "not a domain" }).expect(400);
    await post({ domain: "localhost" }).expect(400);
    await post({ domain: "acme.io", teamId: "00000000-0000-4000-8000-000000000000" }).expect(400);
  });

  it("removes a domain, but not the one the admin signs in with", async () => {
    const { ctx, admin } = await setup();
    await request(ctx.app).delete("/api/admin/domains/example.com").set("Cookie", admin).expect(204);
    const refused = await request(ctx.app).delete("/api/admin/domains/example.org").set("Cookie", admin).expect(409);
    expect(refused.body.error.message).toMatch(/admin@example\.org/);
    await request(ctx.app).delete("/api/admin/domains/unknown.io").set("Cookie", admin).expect(404);

    await requestLink(ctx, "jane@example.com");
    expect(ctx.mailer.sent.at(-1)!.to).not.toBe("jane@example.com");
  });

  it("lets ADMIN_EMAILS sign in and remove their own domain", async () => {
    const { ctx, admin } = await setup({ adminEmails: ["admin@example.org"] });
    await request(ctx.app).delete("/api/admin/domains/example.org").set("Cookie", admin).expect(204);
    await requestLink(ctx, "admin@example.org");
    expect(ctx.mailer.sent.at(-1)!.to).toBe("admin@example.org");
  });
});

describe("Allowed domains linked to a team", () => {
  it("adds new users of the domain (and its subdomains) to the team at their first sign-in", async () => {
    const { ctx, admin, team } = await setup();
    await request(ctx.app)
      .post("/api/admin/domains")
      .set("Cookie", admin)
      .send({ domain: "acme.io", teamId: team.id })
      .expect(201);

    const { cookie } = await loginAs(ctx, "bob@acme.io");
    await loginAs(ctx, "eve@lab.acme.io");
    await loginAs(ctx, "jane@example.com");
    expect(await teamsOf(ctx, "bob@acme.io")).toEqual([team.id]);
    expect(await teamsOf(ctx, "eve@lab.acme.io")).toEqual([team.id]);
    expect(await teamsOf(ctx, "jane@example.com")).toEqual([]);

    const me = (await request(ctx.app).get("/api/me").set("Cookie", cookie).expect(200)).body.user;
    expect(me.teams).toEqual([{ slug: "acme", name: "Acme" }]);
    expect(ctx.audit.events.map((e) => e.action)).toContain("user.teams_joined_by_domain");
  });

  it("retries joining the team at the next sign-in if it failed", async () => {
    const { ctx, admin, team } = await setup();
    await request(ctx.app)
      .post("/api/admin/domains")
      .set("Cookie", admin)
      .send({ domain: "acme.io", teamId: team.id })
      .expect(201);

    vi.spyOn(ctx.teamRepository, "addMembers").mockRejectedValueOnce(new Error("database down"));
    await expect(loginAs(ctx, "bob@acme.io")).rejects.toThrow();
    expect(await teamsOf(ctx, "bob@acme.io")).toEqual([]);

    await loginAs(ctx, "bob@acme.io");
    expect(await teamsOf(ctx, "bob@acme.io")).toEqual([team.id]);
  });

  it("adds an account created before its first web sign-in (MCP stdio) to the team", async () => {
    const { ctx, admin, team } = await setup();
    await request(ctx.app)
      .post("/api/admin/domains")
      .set("Cookie", admin)
      .send({ domain: "acme.io", teamId: team.id })
      .expect(201);
    await ctx.users.create({ email: "bot@acme.io", role: "publisher" });
    await loginAs(ctx, "bot@acme.io");
    expect(await teamsOf(ctx, "bot@acme.io")).toEqual([team.id]);
  });

  it("gives new members access to the team's artifacts right away", async () => {
    const { ctx, admin, team } = await setup();
    await request(ctx.app)
      .post("/api/admin/domains")
      .set("Cookie", admin)
      .send({ domain: "acme.io", teamId: team.id })
      .expect(201);
    const id = (
      await request(ctx.app)
        .post("/api/artifacts")
        .set("Cookie", admin)
        .send({ title: "Roadmap", type: "html", content: "<p>Roadmap</p>", team: "acme" })
        .expect(201)
    ).body.artifact.id;

    const { cookie: member } = await loginAs(ctx, "bob@acme.io");
    await request(ctx.app).get(`/api/artifacts/${id}`).set("Cookie", member).expect(200);
    const { cookie: outsider } = await loginAs(ctx, "jane@example.com");
    await request(ctx.app).get(`/api/artifacts/${id}`).set("Cookie", outsider).expect(404);
  });

  it("adds existing users when a domain is linked, and keeps them when it is unlinked", async () => {
    const { ctx, admin, team } = await setup();
    await loginAs(ctx, "jane@example.com");
    await loginAs(ctx, "john@example.com");

    const linked = await request(ctx.app)
      .patch("/api/admin/domains/example.com")
      .set("Cookie", admin)
      .send({ teamId: team.id })
      .expect(200);
    expect(linked.body).toEqual({
      domain: { domain: "example.com", team: { id: team.id, slug: "acme", name: "Acme" }, userCount: 2 },
      addedToTeam: 2,
    });
    expect(await teamsOf(ctx, "jane@example.com")).toEqual([team.id]);
    expect(await teamsOf(ctx, "admin@example.org")).toEqual([]);

    const unlinked = await request(ctx.app)
      .patch("/api/admin/domains/example.com")
      .set("Cookie", admin)
      .send({ teamId: null })
      .expect(200);
    expect(unlinked.body.domain.team).toBeNull();
    expect(await teamsOf(ctx, "jane@example.com")).toEqual([team.id]);
  });

  it("does not re-add a user the admin removed from the team", async () => {
    const { ctx, admin, team } = await setup();
    await request(ctx.app)
      .patch("/api/admin/domains/example.com")
      .set("Cookie", admin)
      .send({ teamId: team.id })
      .expect(200);
    const { user } = await loginAs(ctx, "jane@example.com");
    await request(ctx.app)
      .put(`/api/admin/users/${user.id}/teams`)
      .set("Cookie", admin)
      .send({ teams: [] })
      .expect(200);
    await loginAs(ctx, "jane@example.com");
    expect(await teamsOf(ctx, "jane@example.com")).toEqual([]);
  });

  it("refuses an unknown domain or team", async () => {
    const { ctx, admin } = await setup();
    await request(ctx.app).patch("/api/admin/domains/acme.io").set("Cookie", admin).send({ teamId: null }).expect(404);
    await request(ctx.app)
      .patch("/api/admin/domains/example.com")
      .set("Cookie", admin)
      .send({ teamId: "00000000-0000-4000-8000-000000000000" })
      .expect(400);
  });
});
