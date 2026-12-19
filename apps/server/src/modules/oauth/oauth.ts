import type { OAuthClientInformationFull } from "@modelcontextprotocol/sdk/shared/auth.js";

export type OAuthClient = OAuthClientInformationFull;

export interface OAuthClientRepository {
  find(clientId: string): Promise<OAuthClient | null>;
  create(client: OAuthClient): Promise<void>;
}

export interface AuthorizationRequest {
  id: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  scopes: string[];
  resource: string | null;
  userId: string | null;
  expiresAt: Date;
  approvedAt: Date | null;
  consumedAt: Date | null;
}

export interface AuthorizationRequestRepository {
  create(
    input: Omit<AuthorizationRequest, "id" | "userId" | "approvedAt" | "consumedAt"> & { requestTokenHash: string },
  ): Promise<void>;
  /** Demande en attente de consentement (non approuvée, non expirée). */
  findPending(requestTokenHash: string, now: Date): Promise<AuthorizationRequest | null>;
  /** Approuve une demande en attente et y attache le code. Renvoie null si elle n'est plus en attente. */
  approve(
    requestTokenHash: string,
    input: { userId: string; codeHash: string },
    now: Date,
  ): Promise<AuthorizationRequest | null>;
  deletePending(requestTokenHash: string): Promise<void>;
  /** Code approuvé, non consommé, non expiré. */
  findByCode(codeHash: string, now: Date): Promise<AuthorizationRequest | null>;
  /** Consomme le code de façon atomique (usage unique). */
  consumeCode(codeHash: string, now: Date): Promise<AuthorizationRequest | null>;
}

export type OAuthTokenKind = "access" | "refresh";

export interface OAuthToken {
  id: string;
  kind: OAuthTokenKind;
  clientId: string;
  userId: string;
  familyId: string;
  scopes: string[];
  resource: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface OAuthTokenRepository {
  create(input: Omit<OAuthToken, "id" | "revokedAt"> & { tokenHash: string }): Promise<void>;
  findByHash(tokenHash: string): Promise<OAuthToken | null>;
  /** Révoque un jeton encore actif. Renvoie false s'il l'était déjà (course entre deux rafraîchissements). */
  revoke(id: string, now: Date): Promise<boolean>;
  revokeFamily(familyId: string, now: Date): Promise<void>;
  /**
   * Connexions actives par utilisateur : une connexion est une famille de jetons (un consentement, puis ses
   * rafraîchissements) dont le jeton de rafraîchissement n'est ni révoqué ni expiré.
   */
  countActiveConnections(userIds: string[], now: Date): Promise<Map<string, number>>;
  /** Révoque tous les jetons encore actifs d'un utilisateur. Renvoie le nombre de connexions coupées. */
  revokeAllForUser(userId: string, now: Date): Promise<number>;
}
