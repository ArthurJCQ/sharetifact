import { and, eq, gt, isNull } from "drizzle-orm";
import type { Database } from "../../../db/client.js";
import { allowedDomains, magicLinks, sessions } from "../../../db/schema.js";
import type { AllowedDomainRepository, MagicLinkRepository, SessionRepository } from "../ports.js";

export class DrizzleMagicLinkRepository implements MagicLinkRepository {
  constructor(private readonly db: Database) {}

  async create(input: { email: string; tokenHash: string; redirectTo: string | null; expiresAt: Date }) {
    await this.db.insert(magicLinks).values(input);
  }

  async consume(tokenHash: string, now: Date) {
    const [row] = await this.db
      .update(magicLinks)
      .set({ usedAt: now })
      .where(and(eq(magicLinks.tokenHash, tokenHash), isNull(magicLinks.usedAt), gt(magicLinks.expiresAt, now)))
      .returning({ email: magicLinks.email, redirectTo: magicLinks.redirectTo });
    return row ?? null;
  }

  async findRedirectTo(tokenHash: string) {
    const [row] = await this.db
      .select({ redirectTo: magicLinks.redirectTo })
      .from(magicLinks)
      .where(eq(magicLinks.tokenHash, tokenHash))
      .limit(1);
    return row?.redirectTo ?? null;
  }
}

export class DrizzleSessionRepository implements SessionRepository {
  constructor(private readonly db: Database) {}

  async create(input: { userId: string; tokenHash: string; expiresAt: Date }) {
    await this.db.insert(sessions).values(input);
  }

  async findUserId(tokenHash: string, now: Date) {
    const [row] = await this.db
      .select({ userId: sessions.userId })
      .from(sessions)
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .limit(1);
    return row?.userId ?? null;
  }

  async delete(tokenHash: string) {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }
}

export class DrizzleAllowedDomainRepository implements AllowedDomainRepository {
  constructor(private readonly db: Database) {}

  async list() {
    const rows = await this.db.select({ domain: allowedDomains.domain }).from(allowedDomains);
    return rows.map((r) => r.domain);
  }
}
