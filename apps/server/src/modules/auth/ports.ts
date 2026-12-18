export interface MagicLinkRecord {
  email: string;
  redirectTo: string | null;
}

export interface MagicLinkRepository {
  create(input: { email: string; tokenHash: string; redirectTo: string | null; expiresAt: Date }): Promise<void>;
  /** Marque le lien comme utilisé, de façon atomique. Renvoie null s'il est inconnu, expiré ou déjà utilisé. */
  consume(tokenHash: string, now: Date): Promise<MagicLinkRecord | null>;
  /** Page de retour d'un lien, même expiré ou déjà utilisé (pour la reproposer après une nouvelle demande). */
  findRedirectTo(tokenHash: string): Promise<string | null>;
}

export interface SessionRepository {
  create(input: { userId: string; tokenHash: string; expiresAt: Date }): Promise<void>;
  /** Renvoie l'id utilisateur d'une session valide. */
  findUserId(tokenHash: string, now: Date): Promise<string | null>;
  delete(tokenHash: string): Promise<void>;
}

export interface AllowedDomainRepository {
  list(): Promise<string[]>;
}

export interface Mailer {
  sendMagicLink(input: { to: string; url: string; expiresInMinutes: number }): Promise<void>;
}
