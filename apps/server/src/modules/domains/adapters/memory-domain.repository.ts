import type { TeamRepository } from "../../teams/teams.js";
import type { AllowedDomain, DomainRepository } from "../domains.js";

/** In-memory implementation, for tests. */
export class MemoryDomainRepository implements DomainRepository {
  readonly rows = new Map<string, AllowedDomain>();

  constructor(
    initial: (string | AllowedDomain)[] = [],
    private readonly teams?: Pick<TeamRepository, "addMembers">,
  ) {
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

  async create(input: AllowedDomain, memberIds: string[]) {
    if (this.rows.has(input.domain)) return null;
    this.rows.set(input.domain, { ...input });
    return this.addMembers(input.teamId, memberIds);
  }

  async setTeam(domain: string, teamId: string | null, memberIds: string[]) {
    const row = this.rows.get(domain);
    if (row) row.teamId = teamId;
    return this.addMembers(teamId, memberIds);
  }

  async delete(domain: string) {
    this.rows.delete(domain);
  }

  private async addMembers(teamId: string | null, userIds: string[]): Promise<number> {
    if (!teamId || userIds.length === 0) return 0;
    if (!this.teams) throw new Error("MemoryDomainRepository: no team repository to add members to");
    return this.teams.addMembers(teamId, userIds);
  }
}
