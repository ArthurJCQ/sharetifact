import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "../../../db/client.js";
import { oauthClients, users } from "../../../db/schema.js";
import type { OAuthTokenKind } from "../oauth.js";
import { DrizzleOAuthTokenRepository } from "./drizzle.repositories.js";

/** Tests sur un vrai Postgres, lancés si TEST_DATABASE_URL est défini (la CI en fournit un). */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("DrizzleOAuthTokenRepository : connexions par utilisateur (Postgres)", () => {
  const { db, pool } = createDatabase(url ?? "postgres://unused");
  const tokens = new DrizzleOAuthTokenRepository(db);
  const now = new Date("2026-12-18T12:00:00Z");
  const later = new Date("2027-01-01T00:00:00Z");
  const earlier = new Date("2026-12-01T00:00:00Z");
  let alice = "";
  let bob = "";

  beforeAll(async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    await db.execute(
      sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public`,
    );
    await migrate(db, { migrationsFolder: path.resolve(here, "../../../db/migrations") });
    const rows = await db
      .insert(users)
      .values([{ email: "alice@example.org" }, { email: "bob@example.org" }])
      .returning();
    [alice, bob] = rows.map((r) => r.id) as [string, string];
    await db.insert(oauthClients).values({ clientId: "claude", metadata: {} });
  });

  afterAll(async () => {
    await pool.end();
  });

  const token = (userId: string, familyId: string, kind: OAuthTokenKind, expiresAt = later) =>
    tokens.create({
      kind,
      clientId: "claude",
      userId,
      familyId,
      scopes: ["mcp"],
      resource: null,
      expiresAt,
      tokenHash: randomUUID(),
    });

  it("compte les familles actives et les révoque toutes pour un utilisateur", async () => {
    const [f1, f2, f3, f4] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    // Alice : deux connexions actives (dont une déjà rafraîchie), une expirée.
    await token(alice, f1, "access");
    await token(alice, f1, "refresh");
    await token(alice, f2, "refresh");
    await token(alice, f2, "refresh");
    await token(alice, f3, "refresh", earlier);
    // Bob : une connexion active.
    await token(bob, f4, "refresh");

    expect(await tokens.countActiveConnections([alice, bob], now)).toEqual(
      new Map([
        [alice, 2],
        [bob, 1],
      ]),
    );
    expect(await tokens.countActiveConnections([], now)).toEqual(new Map());

    expect(await tokens.revokeAllForUser(alice, now)).toBe(2);
    expect(await tokens.countActiveConnections([alice, bob], now)).toEqual(new Map([[bob, 1]]));
    expect(await tokens.revokeAllForUser(alice, now)).toBe(0);
  });
});
