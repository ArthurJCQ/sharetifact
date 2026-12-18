import { asc, eq } from "drizzle-orm";
import type { Database } from "../../../db/client.js";
import { allowedDomains } from "../../../db/schema.js";
import type { AllowedDomain, DomainRepository } from "../domains.js";

const columns = { domain: allowedDomains.domain, teamId: allowedDomains.teamId };

export class DrizzleDomainRepository implements DomainRepository {
  constructor(private readonly db: Database) {}

  list(): Promise<AllowedDomain[]> {
    return this.db.select(columns).from(allowedDomains).orderBy(asc(allowedDomains.domain));
  }

  async find(domain: string): Promise<AllowedDomain | null> {
    const [row] = await this.db.select(columns).from(allowedDomains).where(eq(allowedDomains.domain, domain)).limit(1);
    return row ?? null;
  }

  async create(input: AllowedDomain): Promise<void> {
    await this.db.insert(allowedDomains).values(input);
  }

  async setTeam(domain: string, teamId: string | null): Promise<void> {
    await this.db.update(allowedDomains).set({ teamId }).where(eq(allowedDomains.domain, domain));
  }

  async delete(domain: string): Promise<void> {
    await this.db.delete(allowedDomains).where(eq(allowedDomains.domain, domain));
  }
}
