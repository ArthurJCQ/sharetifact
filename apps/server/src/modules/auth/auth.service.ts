import type { MagicLinkRequest } from "@sharetifact/shared";
import type { Logger } from "pino";
import type { Clock } from "../../shared/clock.js";
import { generateToken, type TokenHasher } from "../../shared/crypto.js";
import { unauthorized } from "../../shared/errors.js";
import type { AuditLog } from "../audit/audit.js";
import type { User, UserRepository } from "../users/user.js";
import { isEmailAllowed } from "./email-policy.js";
import type { AllowedDomainRepository, Mailer, MagicLinkRepository, SessionRepository } from "./ports.js";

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
  allowedDomains: AllowedDomainRepository;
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

    if (!isEmailAllowed(email, await allowedDomains.list())) {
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
    const existing = await users.findByEmail(email);

    if (!existing) {
      return users
        .create({ email, role: isBootstrapAdmin ? "admin" : "viewer" })
        .then((u) => users.update(u.id, { lastLoginAt: now }));
    }
    return users.update(existing.id, {
      lastLoginAt: now,
      ...(isBootstrapAdmin && existing.role !== "admin" ? { role: "admin" as const } : {}),
    });
  }
}
