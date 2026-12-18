import type { TeamDto, TeamRefDto } from "@sharetifact/shared";
import { AppError, badRequest, notFound } from "../../shared/errors.js";
import { slugify } from "../artifacts/artifacts.js";
import type { AuditLog } from "../audit/audit.js";
import type { User, UserRepository } from "../users/user.js";
import { EVERYONE_ALIASES, type Team, type TeamRepository } from "./teams.js";

/** Teams : créées par les admins, elles restreignent la visibilité des artefacts à leurs membres. */
export class TeamsService {
  constructor(private readonly deps: { teams: TeamRepository; users: UserRepository; audit: AuditLog }) {}

  list(): Promise<TeamDto[]> {
    return this.deps.teams.list();
  }

  teamIdsOf(userId: string): Promise<string[]> {
    return this.deps.teams.teamIdsOf(userId);
  }

  teamsOfUsers(userIds: string[]): Promise<Map<string, TeamRefDto[]>> {
    return this.deps.teams.teamsOfUsers(userIds);
  }

  async create(actor: User, name: string): Promise<Team> {
    const slug = slugify(name);
    if (!slug) throw badRequest("Le nom de la team doit contenir au moins une lettre ou un chiffre");
    if (EVERYONE_ALIASES.has(slug)) throw badRequest(`« ${name} » est réservé : il veut dire « Tout le monde »`);
    if (await this.deps.teams.findBySlug(slug)) {
      throw new AppError(409, "conflict", `Une team « ${name} » existe déjà`);
    }
    const team = await this.deps.teams.create({ slug, name: name.trim() });
    await this.deps.audit.record({
      actorId: actor.id,
      action: "team.created",
      targetType: "team",
      targetId: team.id,
      metadata: { slug, name: team.name },
    });
    return team;
  }

  /** Une team encore liée à des artefacts ne se supprime pas : ils deviendraient visibles par tous. */
  async delete(actor: User, id: string): Promise<void> {
    const team = await this.deps.teams.findById(id);
    if (!team) throw notFound("Team introuvable");
    const stats = (await this.deps.teams.list()).find((t) => t.id === id);
    if (stats && stats.artifactCount > 0) {
      throw new AppError(
        409,
        "conflict",
        `La team « ${team.name} » a encore ${stats.artifactCount} artefact(s) : passez-les à une autre team ou à « Tout le monde » avant de la supprimer.`,
      );
    }
    await this.deps.teams.delete(id);
    await this.deps.audit.record({
      actorId: actor.id,
      action: "team.deleted",
      targetType: "team",
      targetId: id,
      metadata: { slug: team.slug, name: team.name },
    });
  }

  async setUserTeams(actor: User, userId: string, teamIds: string[]): Promise<TeamRefDto[]> {
    if (!(await this.deps.users.findById(userId))) throw notFound("Utilisateur introuvable");
    const unique = [...new Set(teamIds)];
    for (const id of unique) {
      if (!(await this.deps.teams.findById(id))) throw badRequest(`Team inconnue : ${id}`);
    }
    await this.deps.teams.setUserTeams(userId, unique);
    await this.deps.audit.record({
      actorId: actor.id,
      action: "user.teams_changed",
      targetType: "user",
      targetId: userId,
      metadata: { teams: unique },
    });
    return (await this.deps.teams.teamsOfUsers([userId])).get(userId) ?? [];
  }
}
