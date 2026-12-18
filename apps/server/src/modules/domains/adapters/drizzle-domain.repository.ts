import { asc, eq } from "drizzle-orm";
import type { Database } from "../../../db/client.js";
import { allowedDomains, teamMembers } from "../../../db/schema.js";
import type { AllowedDomain, DomainRepository } from "../domains.js";

const columns = { domain: allowedDomains.domain, teamId: allowedDomains.teamId };

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export class DrizzleDomainRepository implements DomainRepository {
  constructor(private readonly db: Database) {}

  list(): Promise<AllowedDomain[]> {
    return this.db.select(columns).from(allowedDomains).orderBy(asc(allowedDomains.domain));
  }

  async find(domain: string): Promise<AllowedDomain | null> {
    const [row] = await this.db.select(columns).from(allowedDomains).where(eq(allowedDomains.domain, domain)).limit(1);
    return row ?? null;
  }

  create(input: AllowedDomain, memberIds: string[]): Promise<number | null> {
    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(allowedDomains)
        .values(input)
        .onConflictDoNothing()
        .returning({ domain: allowedDomains.domain });
      if (inserted.length === 0) return null;
      return addMembers(tx, input.teamId, memberIds);
    });
  }

  setTeam(domain: string, teamId: string | null, memberIds: string[]): Promise<number> {
    return this.db.transaction(async (tx) => {
      await tx.update(allowedDomains).set({ teamId }).where(eq(allowedDomains.domain, domain));
      return addMembers(tx, teamId, memberIds);
    });
  }

  async delete(domain: string): Promise<void> {
    await this.db.delete(allowedDomains).where(eq(allowedDomains.domain, domain));
  }
}

async function addMembers(tx: Tx, teamId: string | null, userIds: string[]): Promise<number> {
  if (!teamId || userIds.length === 0) return 0;
  const rows = await tx
    .insert(teamMembers)
    .values([...new Set(userIds)].map((userId) => ({ teamId, userId })))
    .onConflictDoNothing()
    .returning({ userId: teamMembers.userId });
  return rows.length;
}
