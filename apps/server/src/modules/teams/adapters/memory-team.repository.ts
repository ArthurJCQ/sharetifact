import { randomUUID } from "node:crypto";
import type { TeamDto, TeamRefDto } from "@sharetifact/shared";
import type { Team, TeamRepository } from "../teams.js";

/** Implémentation en mémoire, pour les tests. Le nombre d'artefacts est lu par une fonction fournie. */
export class MemoryTeamRepository implements TeamRepository {
  readonly rows = new Map<string, Team>();
  readonly members: { teamId: string; userId: string }[] = [];

  constructor(private readonly artifactCount: (teamId: string) => number = () => 0) {}

  async list(): Promise<TeamDto[]> {
    return [...this.rows.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => ({
        ...t,
        memberCount: this.members.filter((m) => m.teamId === t.id).length,
        artifactCount: this.artifactCount(t.id),
      }));
  }

  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }

  async findBySlug(slug: string) {
    return [...this.rows.values()].find((t) => t.slug === slug) ?? null;
  }

  async create(input: { slug: string; name: string }) {
    const team = { id: randomUUID(), ...input };
    this.rows.set(team.id, team);
    return team;
  }

  async delete(id: string) {
    this.rows.delete(id);
    this.members.splice(0, this.members.length, ...this.members.filter((m) => m.teamId !== id));
  }

  async teamIdsOf(userId: string) {
    return this.members.filter((m) => m.userId === userId).map((m) => m.teamId);
  }

  async teamsOfUsers(userIds: string[]) {
    const map = new Map<string, TeamRefDto[]>();
    for (const m of this.members) {
      const team = this.rows.get(m.teamId);
      if (!team || !userIds.includes(m.userId)) continue;
      map.set(m.userId, [...(map.get(m.userId) ?? []), { slug: team.slug, name: team.name }]);
    }
    for (const list of map.values()) list.sort((a, b) => a.name.localeCompare(b.name));
    return map;
  }

  async setUserTeams(userId: string, teamIds: string[]) {
    const others = this.members.filter((m) => m.userId !== userId);
    this.members.splice(0, this.members.length, ...others, ...teamIds.map((teamId) => ({ teamId, userId })));
  }

  async addMembers(teamId: string, userIds: string[]) {
    // Like the foreign key in Postgres.
    if (!this.rows.has(teamId)) throw new Error(`Unknown team: ${teamId}`);
    const added = [...new Set(userIds)].filter(
      (userId) => !this.members.some((m) => m.teamId === teamId && m.userId === userId),
    );
    this.members.push(...added.map((userId) => ({ teamId, userId })));
    return added.length;
  }
}
