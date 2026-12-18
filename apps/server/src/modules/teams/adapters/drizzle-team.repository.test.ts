import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "../../../db/client.js";
import { users } from "../../../db/schema.js";
import { DrizzleArtifactRepository } from "../../artifacts/adapters/drizzle-artifact.repository.js";
import { DrizzleTeamRepository } from "./drizzle-team.repository.js";

/** Tests sur un vrai Postgres, lancés si TEST_DATABASE_URL est défini (la CI en fournit un). */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("DrizzleTeamRepository et visibilité des artefacts (Postgres)", () => {
  const { db, pool } = createDatabase(url ?? "postgres://unused");
  const teams = new DrizzleTeamRepository(db);
  const artifacts = new DrizzleArtifactRepository(db);
  let author = "";
  let member = "";
  let outsider = "";
  let teamId = "";

  beforeAll(async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    await db.execute(
      sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public`,
    );
    await migrate(db, { migrationsFolder: path.resolve(here, "../../../db/migrations") });
    const rows = await db
      .insert(users)
      .values([
        { email: "auteur@example.org", role: "publisher" },
        { email: "membre@example.org" },
        { email: "autre@example.org" },
      ])
      .returning();
    [author, member, outsider] = rows.map((r) => r.id) as [string, string, string];
    teamId = (await teams.create({ slug: "rh", name: "RH" })).id;
    await teams.create({ slug: "achats", name: "Achats" });
    await teams.setUserTeams(member, [teamId]);
  });

  afterAll(async () => {
    await pool.end();
  });

  const version = () => ({
    type: "html" as const,
    sourcePath: "x",
    renderedPath: "y",
    sha256: "z",
    sizeBytes: 1,
    note: null,
    origin: "upload" as const,
    authorId: author,
  });
  const compat = { dependsOnHostApi: false, dependsOnConnector: false, externalHosts: [], warnings: [] };

  it("gère les membres et compte membres et artefacts", async () => {
    expect(await teams.teamIdsOf(member)).toEqual([teamId]);
    expect((await teams.teamsOfUsers([member, outsider])).get(member)).toEqual([{ slug: "rh", name: "RH" }]);
    const created = await artifacts.create({
      id: "rh0001",
      title: "Bilan",
      description: null,
      categoryId: null,
      teamId,
      status: "published",
      authorId: author,
      tags: [],
      compat,
      version: version(),
    });
    expect(created.team).toEqual({ id: teamId, slug: "rh", name: "RH" });
    expect(await teams.list()).toMatchObject([
      { slug: "achats", memberCount: 0, artifactCount: 0 },
      { slug: "rh", memberCount: 1, artifactCount: 1 },
    ]);
    await teams.setUserTeams(outsider, []);
    expect(await teams.teamIdsOf(outsider)).toEqual([]);
  });

  it("filtre la recherche selon les teams du lecteur", async () => {
    await artifacts.create({
      id: "pub001",
      title: "Public",
      description: null,
      categoryId: null,
      teamId: null,
      status: "published",
      authorId: author,
      tags: [],
      compat,
      version: version(),
    });
    const ids = async (viewer: { id: string; isAdmin: boolean; teamIds: string[] }, seesTeamless = true) =>
      (await artifacts.search({ viewer: { ...viewer, seesTeamless }, limit: 10 })).map((a) => a.id).sort();
    expect(await ids({ id: outsider, isAdmin: false, teamIds: [] })).toEqual(["pub001"]);
    expect(await ids({ id: member, isAdmin: false, teamIds: [teamId] })).toEqual(["pub001", "rh0001"]);
    expect(await ids({ id: author, isAdmin: false, teamIds: [] })).toEqual(["pub001", "rh0001"]);
    expect(await ids({ id: outsider, isAdmin: true, teamIds: [] })).toEqual(["pub001", "rh0001"]);
    // Un lecteur ne voit pas les artefacts sans team (internes), seulement ceux de ses teams.
    expect(await ids({ id: outsider, isAdmin: false, teamIds: [] }, false)).toEqual([]);
    expect(await ids({ id: member, isAdmin: false, teamIds: [teamId] }, false)).toEqual(["rh0001"]);

    const updated = await artifacts.updateMetadata("rh0001", { teamId: null });
    expect(updated.team).toBeNull();
  });

  it("refuse en base la suppression d'une team utilisée", async () => {
    await artifacts.updateMetadata("rh0001", { teamId });
    await expect(teams.delete(teamId)).rejects.toThrow();
  });
});
