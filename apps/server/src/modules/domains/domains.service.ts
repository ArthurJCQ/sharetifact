import type { AllowedDomainDto, CreateAllowedDomainInput } from "@sharetifact/shared";
import { AppError, badRequest, notFound } from "../../shared/errors.js";
import type { AuditLog } from "../audit/audit.js";
import { emailMatchesDomain, isEmailAllowed } from "../auth/email-policy.js";
import type { TeamRepository } from "../teams/teams.js";
import type { User, UserRepository } from "../users/user.js";
import type { DomainRepository } from "./domains.js";

export interface DomainChange {
  domain: AllowedDomainDto;
  /** Existing users of the domain who were just added to its team. */
  addedToTeam: number;
}

/**
 * Allowed email domains, managed by admins. A domain linked to a team puts its users in that team:
 * new users at their first sign-in, existing ones when the link is made. Unlinking removes nobody.
 */
export class DomainsService {
  constructor(
    private readonly deps: { domains: DomainRepository; teams: TeamRepository; users: UserRepository; audit: AuditLog },
    private readonly config: { adminEmails: readonly string[] },
  ) {}

  async list(): Promise<AllowedDomainDto[]> {
    const [domains, teams, users] = await Promise.all([
      this.deps.domains.list(),
      this.deps.teams.list(),
      this.deps.users.list(),
    ]);
    const teamById = new Map(teams.map((t) => [t.id, { id: t.id, slug: t.slug, name: t.name }]));
    return domains.map((d) => ({
      domain: d.domain,
      team: (d.teamId && teamById.get(d.teamId)) || null,
      userCount: users.filter((u) => emailMatchesDomain(u.email, d.domain)).length,
    }));
  }

  async create(actor: User, { domain, teamId }: CreateAllowedDomainInput): Promise<DomainChange> {
    if (await this.deps.domains.find(domain)) {
      throw new AppError(409, "conflict", `Le domaine « ${domain} » est déjà autorisé`);
    }
    await this.assertTeamExists(teamId ?? null);
    await this.deps.domains.create({ domain, teamId: teamId ?? null });
    const addedToTeam = await this.addExistingUsers(domain, teamId ?? null);
    await this.deps.audit.record({
      actorId: actor.id,
      action: "domain.added",
      targetType: "domain",
      targetId: domain,
      metadata: { teamId: teamId ?? null, addedToTeam },
    });
    return { domain: await this.dto(domain), addedToTeam };
  }

  async setTeam(actor: User, domain: string, teamId: string | null): Promise<DomainChange> {
    const existing = await this.deps.domains.find(domain);
    if (!existing) throw notFound("Domaine introuvable");
    await this.assertTeamExists(teamId);
    await this.deps.domains.setTeam(domain, teamId);
    const addedToTeam = teamId === existing.teamId ? 0 : await this.addExistingUsers(domain, teamId);
    await this.deps.audit.record({
      actorId: actor.id,
      action: "domain.team_changed",
      targetType: "domain",
      targetId: domain,
      metadata: { from: existing.teamId, to: teamId, addedToTeam },
    });
    return { domain: await this.dto(domain), addedToTeam };
  }

  /** Refused if the admin would lock themselves out (ADMIN_EMAILS can always sign in). */
  async delete(actor: User, domain: string): Promise<void> {
    if (!(await this.deps.domains.find(domain))) throw notFound("Domaine introuvable");
    const remaining = (await this.deps.domains.list()).map((d) => d.domain).filter((d) => d !== domain);
    if (!this.config.adminEmails.includes(actor.email) && !isEmailAllowed(actor.email, remaining)) {
      throw new AppError(
        409,
        "conflict",
        `Sans « ${domain} », vous ne pourriez plus vous connecter avec ${actor.email}.`,
      );
    }
    await this.deps.domains.delete(domain);
    await this.deps.audit.record({
      actorId: actor.id,
      action: "domain.removed",
      targetType: "domain",
      targetId: domain,
    });
  }

  private async assertTeamExists(teamId: string | null): Promise<void> {
    if (teamId && !(await this.deps.teams.findById(teamId))) throw badRequest(`Team inconnue : ${teamId}`);
  }

  private async addExistingUsers(domain: string, teamId: string | null): Promise<number> {
    if (!teamId) return 0;
    const userIds = (await this.deps.users.list()).filter((u) => emailMatchesDomain(u.email, domain)).map((u) => u.id);
    return this.deps.teams.addMembers(teamId, userIds);
  }

  private async dto(domain: string): Promise<AllowedDomainDto> {
    const found = (await this.list()).find((d) => d.domain === domain);
    if (!found) throw notFound("Domaine introuvable");
    return found;
  }
}
