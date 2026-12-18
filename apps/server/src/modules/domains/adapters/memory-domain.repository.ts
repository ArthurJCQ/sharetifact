import type { AllowedDomain, DomainRepository } from "../domains.js";

/** In-memory implementation, for tests. */
export class MemoryDomainRepository implements DomainRepository {
  readonly rows = new Map<string, AllowedDomain>();

  constructor(initial: (string | AllowedDomain)[] = []) {
    for (const d of initial) {
      const row = typeof d === "string" ? { domain: d, teamId: null } : d;
      this.rows.set(row.domain, row);
    }
  }

  async list() {
    return [...this.rows.values()].sort((a, b) => a.domain.localeCompare(b.domain)).map((d) => ({ ...d }));
  }

  async find(domain: string) {
    const row = this.rows.get(domain);
    return row ? { ...row } : null;
  }

  async create(input: AllowedDomain) {
    this.rows.set(input.domain, { ...input });
  }

  async setTeam(domain: string, teamId: string | null) {
    const row = this.rows.get(domain);
    if (row) row.teamId = teamId;
  }

  async delete(domain: string) {
    this.rows.delete(domain);
  }
}
