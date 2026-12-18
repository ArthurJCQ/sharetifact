/** An email domain allowed to sign in, optionally linked to the team its new users join. */
export interface AllowedDomain {
  domain: string;
  teamId: string | null;
}

export interface DomainRepository {
  /** All allowed domains, by name. */
  list(): Promise<AllowedDomain[]>;
  find(domain: string): Promise<AllowedDomain | null>;
  create(input: AllowedDomain): Promise<void>;
  setTeam(domain: string, teamId: string | null): Promise<void>;
  delete(domain: string): Promise<void>;
}
