/** An email domain allowed to sign in, optionally linked to the team its new users join. */
export interface AllowedDomain {
  domain: string;
  teamId: string | null;
}

export interface DomainRepository {
  /** All allowed domains, by name. */
  list(): Promise<AllowedDomain[]>;
  find(domain: string): Promise<AllowedDomain | null>;
  /**
   * Adds the domain and puts `memberIds` in its team, in one transaction.
   * Returns how many users joined the team, or null if the domain already exists.
   */
  create(input: AllowedDomain, memberIds: string[]): Promise<number | null>;
  /** Links the domain to a team (or none) and puts `memberIds` in it, in one transaction. Returns how many joined. */
  setTeam(domain: string, teamId: string | null, memberIds: string[]): Promise<number>;
  delete(domain: string): Promise<void>;
}
