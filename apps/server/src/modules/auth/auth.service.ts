import type { MagicLinkRequest } from "@sharetifact/shared";
import type { Logger } from "pino";
import type { Clock } from "../../shared/clock.js";
import { generateToken, type TokenHasher } from "../../shared/crypto.js";
import { unauthorized } from "../../shared/errors.js";
import type { AuditLog } from "../audit/audit.js";
import type { User, UserRepository } from "../users/user.js";
import type { DomainRepository } from "../domains/domains.js";
import type { TeamRepository } from "../teams/teams.js";
import { emailMatchesDomain, isEmailAllowed } from "./email-policy.js";
import type { Mailer, MagicLinkRepository, SessionRepository } from "./ports.js";

export const MAGIC_LINK_TTL_MINUTES = 15;
export const SESSION_TTL_DAYS = 30;

export interface AuthServiceConfig {
  appBaseUrl: string;
  adminEmails: readonly string[];
}

export interface AuthServiceDeps {
  users: UserRepository;
  magicLinks: MagicLinkRepository;
  sessions: SessionRepository;
  allowedDomains: Pick<DomainRepository, "list">;
  teams: Pick<TeamRepository, "addMembers">;
  mailer: Mailer;
  audit: AuditLog;
  hasher: TokenHasher;
  clock: Clock;
  logger: Logger;
}

export interface CreatedSession {
  token: string;
  expiresAt: Date;
  redirectTo: string;
  user: User;
}

export class AuthService {
  constructor(
    private readonly deps: AuthServiceDeps,
    private readonly config: AuthServiceConfig,
  ) {}

  /**
   * Envoie un lien de connexion si l'email est autorisé.
   * Ne révèle jamais si l'adresse est acceptée (pas d'énumération).
   */
  async requestMagicLink({ email, redirectTo }: MagicLinkRequest): Promise<void> {
    const { allowedDomains, magicLinks, mailer, hasher, clock, logger } = this.deps;

    const domains = (await allowedDomains.list()).map((d) => d.domain);
    // ADMIN_EMAILS can always sign in, so an admin cannot lock themselves out by editing the domains.
    if (!this.config.adminEmails.includes(email) && !isEmailAllowed(email, domains)) {
      logger.info({ domain: email.split("@")[1] }, "Lien magique refusé : domaine non autorisé");
      return;
    }

    const token = generateToken();
    const expiresAt = new Date(clock.now().getTime() + MAGIC_LINK_TTL_MINUTES * 60_000);
    await magicLinks.create({ email, tokenHash: hasher.hash(token), redirectTo: redirectTo ?? null, expiresAt });

    const url = `${this.config.appBaseUrl}/auth/callback?token=${encodeURIComponent(token)}`;
    await mailer.sendMagicLink({ to: email, url, expiresInMinutes: MAGIC_LINK_TTL_MINUTES });
  }

  /** Échange un lien magique contre une session. */
  async consumeMagicLink(token: string): Promise<CreatedSession> {
    const { magicLinks, sessions, hasher, clock, audit } = this.deps;
    const now = clock.now();

    const link = await magicLinks.consume(hasher.hash(token), now);
    if (!link) throw unauthorized("Lien invalide ou expiré");

    const user = await this.upsertUserOnLogin(link.email, now);

    const sessionToken = generateToken();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_DAYS * 86_400_000);
    await sessions.create({ userId: user.id, tokenHash: hasher.hash(sessionToken), expiresAt });
    await audit.record({ actorId: user.id, action: "auth.login", targetType: "user", targetId: user.id });

    return { token: sessionToken, expiresAt, redirectTo: link.redirectTo ?? "/", user };
  }

  /** Page de retour d'un lien inutilisable, pour ne pas la perdre si l'utilisateur redemande un lien. */
  async redirectForMagicLink(token: string): Promise<string | null> {
    if (!token) return null;
    return this.deps.magicLinks.findRedirectTo(this.deps.hasher.hash(token));
  }

  async authenticate(sessionToken: string): Promise<User | null> {
    const userId = await this.deps.sessions.findUserId(this.deps.hasher.hash(sessionToken), this.deps.clock.now());
    return userId ? this.deps.users.findById(userId) : null;
  }

  async logout(sessionToken: string): Promise<void> {
    await this.deps.sessions.delete(this.deps.hasher.hash(sessionToken));
  }

  private async upsertUserOnLogin(email: string, now: Date): Promise<User> {
    const { users } = this.deps;
    const isBootstrapAdmin = this.config.adminEmails.includes(email);
    const user =
      (await users.findByEmail(email)) ?? (await users.create({ email, role: isBootstrapAdmin ? "admin" : "viewer" }));

    // First sign-in, even for an account created elsewhere (MCP stdio): lastLoginAt is only set once the
    // teams are joined, so a failure here is retried at the next sign-in.
    if (!user.lastLoginAt) await this.joinDomainTeams(user);
    return users.update(user.id, {
      lastLoginAt: now,
      ...(isBootstrapAdmin && user.role !== "admin" ? { role: "admin" as const } : {}),
    });
  }

  /** At their first sign-in, a user joins the teams linked to their email domain (subdomains included). */
  private async joinDomainTeams(user: User): Promise<void> {
    const { allowedDomains, teams, audit } = this.deps;
    const teamIds = new Set(
      (await allowedDomains.list())
        .filter((d) => d.teamId && emailMatchesDomain(user.email, d.domain))
        .map((d) => d.teamId!),
    );
    if (teamIds.size === 0) return;
    for (const teamId of teamIds) await teams.addMembers(teamId, [user.id]);
    await audit.record({
      actorId: user.id,
      action: "user.teams_joined_by_domain",
      targetType: "user",
      targetId: user.id,
      metadata: { teams: [...teamIds] },
    });
  }
}
