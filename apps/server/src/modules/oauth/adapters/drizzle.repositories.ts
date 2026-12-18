import { and, countDistinct, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Database } from "../../../db/client.js";
import { oauthAuthorizationRequests, oauthClients, oauthTokens } from "../../../db/schema.js";
import type {
  AuthorizationRequest,
  AuthorizationRequestRepository,
  OAuthClient,
  OAuthClientRepository,
  OAuthTokenRepository,
} from "../oauth.js";

export class DrizzleOAuthClientRepository implements OAuthClientRepository {
  constructor(private readonly db: Database) {}

  async find(clientId: string) {
    const [row] = await this.db.select().from(oauthClients).where(eq(oauthClients.clientId, clientId)).limit(1);
    return row ? (row.metadata as OAuthClient) : null;
  }

  async create(client: OAuthClient) {
    await this.db
      .insert(oauthClients)
      .values({ clientId: client.client_id, metadata: client as Record<string, unknown> });
  }
}

const requestColumns = {
  id: oauthAuthorizationRequests.id,
  clientId: oauthAuthorizationRequests.clientId,
  redirectUri: oauthAuthorizationRequests.redirectUri,
  codeChallenge: oauthAuthorizationRequests.codeChallenge,
  state: oauthAuthorizationRequests.state,
  scopes: oauthAuthorizationRequests.scopes,
  resource: oauthAuthorizationRequests.resource,
  userId: oauthAuthorizationRequests.userId,
  expiresAt: oauthAuthorizationRequests.expiresAt,
  approvedAt: oauthAuthorizationRequests.approvedAt,
  consumedAt: oauthAuthorizationRequests.consumedAt,
};

export class DrizzleAuthorizationRequestRepository implements AuthorizationRequestRepository {
  constructor(private readonly db: Database) {}

  async create(input: Parameters<AuthorizationRequestRepository["create"]>[0]) {
    await this.db.insert(oauthAuthorizationRequests).values(input);
  }

  private pending(hash: string, now: Date) {
    return and(
      eq(oauthAuthorizationRequests.requestTokenHash, hash),
      isNull(oauthAuthorizationRequests.approvedAt),
      gt(oauthAuthorizationRequests.expiresAt, now),
    );
  }

  private validCode(codeHash: string, now: Date) {
    return and(
      eq(oauthAuthorizationRequests.codeHash, codeHash),
      isNull(oauthAuthorizationRequests.consumedAt),
      gt(oauthAuthorizationRequests.expiresAt, now),
    );
  }

  async findPending(hash: string, now: Date): Promise<AuthorizationRequest | null> {
    const [row] = await this.db.select(requestColumns).from(oauthAuthorizationRequests).where(this.pending(hash, now));
    return row ?? null;
  }

  async approve(hash: string, input: { userId: string; codeHash: string }, now: Date) {
    const [row] = await this.db
      .update(oauthAuthorizationRequests)
      .set({ ...input, approvedAt: now })
      .where(this.pending(hash, now))
      .returning(requestColumns);
    return row ?? null;
  }

  async deletePending(hash: string) {
    await this.db
      .delete(oauthAuthorizationRequests)
      .where(and(eq(oauthAuthorizationRequests.requestTokenHash, hash), isNull(oauthAuthorizationRequests.approvedAt)));
  }

  async findByCode(codeHash: string, now: Date) {
    const [row] = await this.db
      .select(requestColumns)
      .from(oauthAuthorizationRequests)
      .where(this.validCode(codeHash, now));
    return row ?? null;
  }

  async consumeCode(codeHash: string, now: Date) {
    const [row] = await this.db
      .update(oauthAuthorizationRequests)
      .set({ consumedAt: now })
      .where(this.validCode(codeHash, now))
      .returning(requestColumns);
    return row ?? null;
  }
}

export class DrizzleOAuthTokenRepository implements OAuthTokenRepository {
  constructor(private readonly db: Database) {}

  async create(input: Parameters<OAuthTokenRepository["create"]>[0]) {
    await this.db.insert(oauthTokens).values(input);
  }

  async findByHash(hash: string) {
    const [row] = await this.db.select().from(oauthTokens).where(eq(oauthTokens.tokenHash, hash)).limit(1);
    if (!row) return null;
    const { tokenHash: _hash, createdAt: _created, ...token } = row;
    return token;
  }

  async revoke(id: string, now: Date) {
    const rows = await this.db
      .update(oauthTokens)
      .set({ revokedAt: now })
      .where(and(eq(oauthTokens.id, id), isNull(oauthTokens.revokedAt)))
      .returning({ id: oauthTokens.id });
    return rows.length > 0;
  }

  async revokeFamily(familyId: string, now: Date) {
    await this.db
      .update(oauthTokens)
      .set({ revokedAt: now })
      .where(and(eq(oauthTokens.familyId, familyId), isNull(oauthTokens.revokedAt)));
  }

  async countActiveConnections(userIds: string[], now: Date) {
    if (userIds.length === 0) return new Map<string, number>();
    const rows = await this.db
      .select({ userId: oauthTokens.userId, connections: countDistinct(oauthTokens.familyId) })
      .from(oauthTokens)
      .where(and(inArray(oauthTokens.userId, userIds), this.activeRefresh(now)))
      .groupBy(oauthTokens.userId);
    return new Map(rows.map((r) => [r.userId, Number(r.connections)]));
  }

  async revokeAllForUser(userId: string, now: Date) {
    return this.db.transaction(async (tx) => {
      const [active] = await tx
        .select({ connections: countDistinct(oauthTokens.familyId) })
        .from(oauthTokens)
        .where(and(eq(oauthTokens.userId, userId), this.activeRefresh(now)));
      await tx
        .update(oauthTokens)
        .set({ revokedAt: now })
        .where(and(eq(oauthTokens.userId, userId), isNull(oauthTokens.revokedAt)));
      return Number(active?.connections ?? 0);
    });
  }

  private activeRefresh(now: Date) {
    return and(eq(oauthTokens.kind, "refresh"), isNull(oauthTokens.revokedAt), gt(oauthTokens.expiresAt, now));
  }
}
