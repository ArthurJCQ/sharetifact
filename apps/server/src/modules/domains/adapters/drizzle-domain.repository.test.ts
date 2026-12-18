import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "../../../db/client.js";
import { users } from "../../../db/schema.js";
import { seedReferenceData } from "../../../db/seed.js";
import { DrizzleTeamRepository } from "../../teams/adapters/drizzle-team.repository.js";
import { DrizzleDomainRepository } from "./drizzle-domain.repository.js";

/** Runs against a real Postgres when TEST_DATABASE_URL is set (CI provides one). */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("DrizzleDomainRepository (Postgres)", () => {
  const { db, pool } = createDatabase(url ?? "postgres://unused");
  const domains = new DrizzleDomainRepository(db);
  const teams = new DrizzleTeamRepository(db);

  beforeAll(async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    await db.execute(
      sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public`,
    );
    await migrate(db, { migrationsFolder: path.resolve(here, "../../../db/migrations") });
  });

  afterAll(async () => {
    await pool.end();
  });

  it("seeds ALLOWED_EMAIL_DOMAINS only while the list is empty", async () => {
    await seedReferenceData(db, ["example.com", "example.org"]);
    await domains.delete("example.org");
    await seedReferenceData(db, ["example.com", "example.org", "acme.io"]);
    expect(await domains.list()).toEqual([{ domain: "example.com", teamId: null }]);
  });

  it("does not seed ALLOWED_EMAIL_DOMAINS again once an admin has emptied the list", async () => {
    await domains.delete("example.com");
    await seedReferenceData(db, ["example.com"]);
    expect(await domains.list()).toEqual([]);
  });

  it("links a domain to a team, and unlinks it when the team is deleted", async () => {
    const team = await teams.create({ slug: "acme", name: "Acme" });
    expect(await domains.create({ domain: "acme.io", teamId: team.id }, [])).toBe(0);
    expect(await domains.create({ domain: "acme.io", teamId: null }, [])).toBeNull();
    expect(await domains.find("acme.io")).toEqual({ domain: "acme.io", teamId: team.id });
    await teams.delete(team.id);
    expect(await domains.find("acme.io")).toEqual({ domain: "acme.io", teamId: null });
  });

  it("adds team members without duplicates", async () => {
    const team = await teams.create({ slug: "lab", name: "Lab" });
    const [a, b] = (
      await db
        .insert(users)
        .values([{ email: "a@acme.io" }, { email: "b@acme.io" }])
        .returning()
    ).map((u) => u.id) as [string, string];
    expect(await teams.addMembers(team.id, [a])).toBe(1);
    expect(await teams.addMembers(team.id, [a, b, b])).toBe(1);
    expect(await teams.addMembers(team.id, [])).toBe(0);
    expect((await teams.list()).find((t) => t.id === team.id)?.memberCount).toBe(2);
  });

  it("links a domain and adds its users in one transaction", async () => {
    const team = await teams.create({ slug: "ops", name: "Ops" });
    const [u] = await db.insert(users).values({ email: "u@ops.io" }).returning();
    expect(await domains.create({ domain: "ops.io", teamId: null }, [])).toBe(0);

    // An unknown user makes the insert fail: the link is rolled back with it.
    await expect(domains.setTeam("ops.io", team.id, [u!.id, "00000000-0000-4000-8000-000000000000"])).rejects.toThrow();
    expect(await domains.find("ops.io")).toEqual({ domain: "ops.io", teamId: null });

    expect(await domains.setTeam("ops.io", team.id, [u!.id])).toBe(1);
    expect(await teams.teamIdsOf(u!.id)).toEqual([team.id]);
  });
});
