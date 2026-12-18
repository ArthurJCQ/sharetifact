import { randomUUID } from "node:crypto";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidTokenError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { AuthorizationParams, OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { OAuthTokenRevocationRequest, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import type { Response } from "express";
import type { Clock } from "../../shared/clock.js";
import { generateToken, type TokenHasher } from "../../shared/crypto.js";
import { forbidden } from "../../shared/errors.js";
import type { AuditLog } from "../audit/audit.js";
import { canPublish } from "../artifacts/artifacts.service.js";
import type { User } from "../users/user.js";
import type {
  AuthorizationRequest,
  AuthorizationRequestRepository,
  OAuthClient,
  OAuthClientRepository,
  OAuthTokenRepository,
} from "./oauth.js";

export const ACCESS_TOKEN_TTL_SECONDS = 3600;
export const REFRESH_TOKEN_TTL_DAYS = 30;
export const AUTHORIZATION_REQUEST_TTL_MINUTES = 10;
export const SCOPES_SUPPORTED = ["mcp", "offline_access"];

/**
 * Redirections acceptées à l'enregistrement d'un client, en plus des boucles locales (clients en ligne
 * de commande ou de bureau) : celles des assistants web courants. D'autres clients MCP s'ajoutent
 * avec OAUTH_EXTRA_REDIRECT_URIS.
 */
export const DEFAULT_REDIRECT_URIS = [
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
  "https://chatgpt.com/connector_platform_oauth_redirect",
];

export interface OAuthServiceDeps {
  clients: OAuthClientRepository;
  requests: AuthorizationRequestRepository;
  tokens: OAuthTokenRepository;
  audit: AuditLog;
  hasher: TokenHasher;
  clock: Clock;
}

export interface OAuthServiceConfig {
  /** Chemin de l'écran de consentement ; le jeton de la demande y est ajouté. */
  consentPath: string;
  allowedRedirectUris: readonly string[];
}

export interface PendingConsent {
  request: AuthorizationRequest;
  client: OAuthClient;
}

function isLoopback(uri: string): boolean {
  try {
    const url = new URL(uri);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Serveur d'autorisation OAuth 2.1 du connecteur MCP, branché sur le routeur du SDK MCP.
 * Le consentement réutilise la session magic link ; seuls les Auteurs (publisher) et admins peuvent l'accorder.
 */
export class OAuthService implements OAuthServerProvider {
  constructor(
    private readonly deps: OAuthServiceDeps,
    private readonly config: OAuthServiceConfig,
  ) {}

  get clientsStore(): OAuthRegisteredClientsStore {
    return {
      getClient: async (clientId) => (await this.deps.clients.find(clientId)) ?? undefined,
      registerClient: async (client) => {
        const refused = client.redirect_uris.filter(
          (uri) => !this.config.allowedRedirectUris.includes(uri) && !isLoopback(uri),
        );
        if (refused.length > 0) {
          throw new InvalidClientMetadataError(`redirect_uri non autorisée : ${refused.join(", ")}`);
        }
        const full = client as OAuthClient;
        await this.deps.clients.create(full);
        return full;
      },
    };
  }

  // ─── Autorisation et consentement ───────────────────────────────────────

  async authorize(client: OAuthClient, params: AuthorizationParams, res: Response): Promise<void> {
    const requestToken = generateToken();
    const now = this.deps.clock.now();
    const requested = params.scopes ?? [];
    const scopes = requested.filter((s) => SCOPES_SUPPORTED.includes(s));
    await this.deps.requests.create({
      requestTokenHash: this.deps.hasher.hash(requestToken),
      clientId: client.client_id,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      state: params.state ?? null,
      scopes: scopes.length > 0 ? scopes : ["mcp"],
      resource: params.resource?.href ?? null,
      expiresAt: new Date(now.getTime() + AUTHORIZATION_REQUEST_TTL_MINUTES * 60_000),
    });
    res.redirect(302, `${this.config.consentPath}/${encodeURIComponent(requestToken)}`);
  }

  async getPendingConsent(requestToken: string): Promise<PendingConsent | null> {
    const request = await this.deps.requests.findPending(this.deps.hasher.hash(requestToken), this.deps.clock.now());
    if (!request) return null;
    const client = await this.deps.clients.find(request.clientId);
    return client ? { request, client } : null;
  }

  /** Accorde l'accès : émet le code et renvoie l'URL de retour vers le client. */
  async approve(requestToken: string, user: User): Promise<string | null> {
    if (!canPublish(user)) {
      throw forbidden("Le connecteur Sharetifact est réservé aux Auteurs. Demandez le rôle à un administrateur.");
    }
    const code = generateToken();
    const request = await this.deps.requests.approve(
      this.deps.hasher.hash(requestToken),
      { userId: user.id, codeHash: this.deps.hasher.hash(code) },
      this.deps.clock.now(),
    );
    if (!request) return null;
    await this.deps.audit.record({
      actorId: user.id,
      action: "oauth.consent_granted",
      targetType: "oauth_client",
      targetId: request.clientId,
    });
    return redirectWith(request, { code });
  }

  /** Refuse l'accès : renvoie l'URL de retour avec error=access_denied. */
  async deny(requestToken: string): Promise<string | null> {
    const hash = this.deps.hasher.hash(requestToken);
    const request = await this.deps.requests.findPending(hash, this.deps.clock.now());
    if (!request) return null;
    await this.deps.requests.deletePending(hash);
    return redirectWith(request, { error: "access_denied", error_description: "Accès refusé par l'utilisateur" });
  }

  // ─── Jetons ─────────────────────────────────────────────────────────────

  async challengeForAuthorizationCode(client: OAuthClient, code: string): Promise<string> {
    const request = await this.deps.requests.findByCode(this.deps.hasher.hash(code), this.deps.clock.now());
    if (!request || request.clientId !== client.client_id) throw new InvalidGrantError("Code d'autorisation invalide");
    return request.codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClient,
    code: string,
    _codeVerifier?: string,
    redirectUri?: string,
    resource?: URL,
  ): Promise<OAuthTokens> {
    const request = await this.deps.requests.consumeCode(this.deps.hasher.hash(code), this.deps.clock.now());
    if (!request || request.clientId !== client.client_id || !request.userId) {
      throw new InvalidGrantError("Code d'autorisation invalide ou déjà utilisé");
    }
    if (redirectUri !== undefined && redirectUri !== request.redirectUri) {
      throw new InvalidGrantError("redirect_uri différente de celle de l'autorisation");
    }
    if (resource && request.resource && resource.href !== request.resource) {
      throw new InvalidGrantError("resource différente de celle de l'autorisation");
    }
    return this.issueTokens({
      clientId: client.client_id,
      userId: request.userId,
      familyId: randomUUID(),
      scopes: request.scopes,
      resource: request.resource ?? resource?.href ?? null,
    });
  }

  /** Rafraîchissement tournant : l'ancien jeton est révoqué ; une réutilisation révoque toute la connexion. */
  async exchangeRefreshToken(client: OAuthClient, refreshToken: string, scopes?: string[]): Promise<OAuthTokens> {
    const now = this.deps.clock.now();
    const token = await this.deps.tokens.findByHash(this.deps.hasher.hash(refreshToken));
    if (!token || token.kind !== "refresh" || token.clientId !== client.client_id) {
      throw new InvalidGrantError("Jeton de rafraîchissement invalide");
    }
    if (token.revokedAt) {
      await this.deps.tokens.revokeFamily(token.familyId, now);
      throw new InvalidGrantError("Jeton de rafraîchissement déjà utilisé : la connexion a été révoquée");
    }
    if (token.expiresAt <= now) throw new InvalidGrantError("Jeton de rafraîchissement expiré");
    if (!(await this.deps.tokens.revoke(token.id, now)))
      throw new InvalidGrantError("Jeton de rafraîchissement déjà utilisé");

    const narrowed = scopes?.length ? token.scopes.filter((s) => scopes.includes(s)) : token.scopes;
    return this.issueTokens({
      clientId: token.clientId,
      userId: token.userId,
      familyId: token.familyId,
      scopes: narrowed,
      resource: token.resource,
    });
  }

  async verifyAccessToken(accessToken: string): Promise<AuthInfo> {
    const token = await this.deps.tokens.findByHash(this.deps.hasher.hash(accessToken));
    if (!token || token.kind !== "access" || token.revokedAt || token.expiresAt <= this.deps.clock.now()) {
      throw new InvalidTokenError("Jeton invalide ou expiré");
    }
    return {
      token: accessToken,
      clientId: token.clientId,
      scopes: token.scopes,
      expiresAt: Math.floor(token.expiresAt.getTime() / 1000),
      ...(token.resource ? { resource: new URL(token.resource) } : {}),
      extra: { userId: token.userId },
    };
  }

  async revokeToken(client: OAuthClient, request: OAuthTokenRevocationRequest): Promise<void> {
    const token = await this.deps.tokens.findByHash(this.deps.hasher.hash(request.token));
    if (!token || token.clientId !== client.client_id) return;
    const now = this.deps.clock.now();
    if (token.kind === "refresh") await this.deps.tokens.revokeFamily(token.familyId, now);
    else await this.deps.tokens.revoke(token.id, now);
  }

  private async issueTokens(input: {
    clientId: string;
    userId: string;
    familyId: string;
    scopes: string[];
    resource: string | null;
  }): Promise<OAuthTokens> {
    const now = this.deps.clock.now().getTime();
    const accessToken = `sta_${generateToken()}`;
    const refreshToken = `str_${generateToken()}`;
    await this.deps.tokens.create({
      ...input,
      kind: "access",
      tokenHash: this.deps.hasher.hash(accessToken),
      expiresAt: new Date(now + ACCESS_TOKEN_TTL_SECONDS * 1000),
    });
    await this.deps.tokens.create({
      ...input,
      kind: "refresh",
      tokenHash: this.deps.hasher.hash(refreshToken),
      expiresAt: new Date(now + REFRESH_TOKEN_TTL_DAYS * 86_400_000),
    });
    return {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: refreshToken,
      scope: input.scopes.join(" "),
    };
  }
}

function redirectWith(request: AuthorizationRequest, params: Record<string, string>): string {
  const url = new URL(request.redirectUri);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  if (request.state) url.searchParams.set("state", request.state);
  return url.href;
}
