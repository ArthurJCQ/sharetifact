import type { TeamDto, TeamRefDto } from "@sharetifact/shared";
import { asc, countDistinct, eq, inArray } from "drizzle-orm";
import type { Database } from "../../../db/client.js";
import { artifacts, teamMembers, teams } from "../../../db/schema.js";
import type { Team, TeamRepository } from "../teams.js";

export class DrizzleTeamRepository implements TeamRepository {
  constructor(private readonly db: Database) {}

  async list(): Promise<TeamDto[]> {
    const rows = await this.db
      .select({
        id: teams.id,
        slug: teams.slug,
        name: teams.name,
        memberCount: countDistinct(teamMembers.userId),
        artifactCount: countDistinct(artifacts.id),
      })
      .from(teams)
      .leftJoin(teamMembers, eq(teamMembers.teamId, teams.id))
      .leftJoin(artifacts, eq(artifacts.teamId, teams.id))
      .groupBy(teams.id)
      .orderBy(asc(teams.name));
    return rows.map((r) => ({ ...r, memberCount: Number(r.memberCount), artifactCount: Number(r.artifactCount) }));
  }

  async findById(id: string): Promise<Team | null> {
    const [row] = await this.db
      .select({ id: teams.id, slug: teams.slug, name: teams.name })
      .from(teams)
      .where(eq(teams.id, id))
      .limit(1);
    return row ?? null;
  }

  async findBySlug(slug: string): Promise<Team | null> {
    const [row] = await this.db
      .select({ id: teams.id, slug: teams.slug, name: teams.name })
      .from(teams)
      .where(eq(teams.slug, slug))
      .limit(1);
    return row ?? null;
  }

  async create(input: { slug: string; name: string }): Promise<Team> {
    const [row] = await this.db
      .insert(teams)
      .values(input)
      .returning({ id: teams.id, slug: teams.slug, name: teams.name });
    if (!row) throw new Error("Création de team échouée");
    return row;
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(teams).where(eq(teams.id, id));
  }

  async teamIdsOf(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ teamId: teamMembers.teamId })
      .from(teamMembers)
      .where(eq(teamMembers.userId, userId));
    return rows.map((r) => r.teamId);
  }

  async teamsOfUsers(userIds: string[]): Promise<Map<string, TeamRefDto[]>> {
    const map = new Map<string, TeamRefDto[]>();
    if (userIds.length === 0) return map;
    const rows = await this.db
      .select({ userId: teamMembers.userId, slug: teams.slug, name: teams.name })
      .from(teamMembers)
      .innerJoin(teams, eq(teams.id, teamMembers.teamId))
      .where(inArray(teamMembers.userId, userIds))
      .orderBy(asc(teams.name));
    for (const r of rows) map.set(r.userId, [...(map.get(r.userId) ?? []), { slug: r.slug, name: r.name }]);
    return map;
  }

  async setUserTeams(userId: string, teamIds: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(teamMembers).where(eq(teamMembers.userId, userId));
      if (teamIds.length > 0) await tx.insert(teamMembers).values(teamIds.map((teamId) => ({ teamId, userId })));
    });
  }

  async addMembers(teamId: string, userIds: string[]): Promise<number> {
    if (userIds.length === 0) return 0;
    const rows = await this.db
      .insert(teamMembers)
      .values([...new Set(userIds)].map((userId) => ({ teamId, userId })))
      .onConflictDoNothing()
      .returning({ userId: teamMembers.userId });
    return rows.length;
  }
}
