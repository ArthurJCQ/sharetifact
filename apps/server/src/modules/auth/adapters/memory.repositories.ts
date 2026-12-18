import type { AllowedDomainRepository, Mailer, MagicLinkRepository, SessionRepository } from "../ports.js";

/** Implémentations en mémoire, pour les tests. */

interface StoredLink {
  email: string;
  tokenHash: string;
  redirectTo: string | null;
  expiresAt: Date;
  usedAt: Date | null;
}

export class MemoryMagicLinkRepository implements MagicLinkRepository {
  readonly rows: StoredLink[] = [];

  async create(input: Omit<StoredLink, "usedAt">) {
    this.rows.push({ ...input, usedAt: null });
  }

  async consume(tokenHash: string, now: Date) {
    const link = this.rows.find((l) => l.tokenHash === tokenHash && !l.usedAt && l.expiresAt > now);
    if (!link) return null;
    link.usedAt = now;
    return { email: link.email, redirectTo: link.redirectTo };
  }

  async findRedirectTo(tokenHash: string) {
    return this.rows.find((l) => l.tokenHash === tokenHash)?.redirectTo ?? null;
  }
}

export class MemorySessionRepository implements SessionRepository {
  readonly rows = new Map<string, { userId: string; expiresAt: Date }>();

  async create(input: { userId: string; tokenHash: string; expiresAt: Date }) {
    this.rows.set(input.tokenHash, { userId: input.userId, expiresAt: input.expiresAt });
  }

  async findUserId(tokenHash: string, now: Date) {
    const s = this.rows.get(tokenHash);
    return s && s.expiresAt > now ? s.userId : null;
  }

  async delete(tokenHash: string) {
    this.rows.delete(tokenHash);
  }
}

export class MemoryAllowedDomainRepository implements AllowedDomainRepository {
  constructor(private readonly domains: string[]) {}

  async list() {
    return this.domains;
  }
}

export class MemoryMailer implements Mailer {
  readonly sent: { to: string; url: string; expiresInMinutes: number }[] = [];

  async sendMagicLink(input: { to: string; url: string; expiresInMinutes: number }) {
    this.sent.push(input);
  }
}
