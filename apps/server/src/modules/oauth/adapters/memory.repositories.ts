import { randomUUID } from "node:crypto";
import type {
  AuthorizationRequest,
  AuthorizationRequestRepository,
  OAuthClient,
  OAuthClientRepository,
  OAuthToken,
  OAuthTokenRepository,
} from "../oauth.js";

export class MemoryOAuthClientRepository implements OAuthClientRepository {
  readonly rows = new Map<string, OAuthClient>();
  async find(clientId: string) {
    return this.rows.get(clientId) ?? null;
  }
  async create(client: OAuthClient) {
    this.rows.set(client.client_id, client);
  }
}

type RequestRow = AuthorizationRequest & { requestTokenHash: string; codeHash: string | null };

export class MemoryAuthorizationRequestRepository implements AuthorizationRequestRepository {
  readonly rows: RequestRow[] = [];

  async create(input: Parameters<AuthorizationRequestRepository["create"]>[0]) {
    this.rows.push({ ...input, id: randomUUID(), userId: null, codeHash: null, approvedAt: null, consumedAt: null });
  }
  async findPending(hash: string, now: Date) {
    return this.rows.find((r) => r.requestTokenHash === hash && !r.approvedAt && r.expiresAt > now) ?? null;
  }
  async approve(hash: string, input: { userId: string; codeHash: string }, now: Date) {
    const row = await this.findPending(hash, now);
    if (!row) return null;
    Object.assign(row, input, { approvedAt: now });
    return row;
  }
  async deletePending(hash: string) {
    const i = this.rows.findIndex((r) => r.requestTokenHash === hash && !r.approvedAt);
    if (i >= 0) this.rows.splice(i, 1);
  }
  async findByCode(codeHash: string, now: Date) {
    return this.rows.find((r) => r.codeHash === codeHash && !r.consumedAt && r.expiresAt > now) ?? null;
  }
  async consumeCode(codeHash: string, now: Date) {
    const row = await this.findByCode(codeHash, now);
    if (!row) return null;
    row.consumedAt = now;
    return row;
  }
}

export class MemoryOAuthTokenRepository implements OAuthTokenRepository {
  readonly rows: (OAuthToken & { tokenHash: string })[] = [];

  async create(input: Parameters<OAuthTokenRepository["create"]>[0]) {
    this.rows.push({ ...input, id: randomUUID(), revokedAt: null });
  }
  async findByHash(hash: string) {
    return this.rows.find((r) => r.tokenHash === hash) ?? null;
  }
  async revoke(id: string, now: Date) {
    const row = this.rows.find((r) => r.id === id && !r.revokedAt);
    if (!row) return false;
    row.revokedAt = now;
    return true;
  }
  async revokeFamily(familyId: string, now: Date) {
    for (const row of this.rows) if (row.familyId === familyId && !row.revokedAt) row.revokedAt = now;
  }
  async countActiveConnections(userIds: string[], now: Date) {
    const families = new Map<string, Set<string>>();
    for (const row of this.activeRefresh(now)) {
      if (!userIds.includes(row.userId)) continue;
      families.set(row.userId, (families.get(row.userId) ?? new Set()).add(row.familyId));
    }
    return new Map([...families].map(([userId, set]) => [userId, set.size]));
  }
  async revokeAllForUser(userId: string, now: Date) {
    const connections = new Set(
      this.activeRefresh(now)
        .filter((r) => r.userId === userId)
        .map((r) => r.familyId),
    );
    for (const row of this.rows) if (row.userId === userId && !row.revokedAt) row.revokedAt = now;
    return connections.size;
  }
  private activeRefresh(now: Date) {
    return this.rows.filter((r) => r.kind === "refresh" && !r.revokedAt && r.expiresAt > now);
  }
}
