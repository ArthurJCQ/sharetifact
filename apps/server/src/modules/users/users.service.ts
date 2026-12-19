import type { Role, UserDto } from "@sharetifact/shared";
import { badRequest, notFound } from "../../shared/errors.js";
import type { Clock } from "../../shared/clock.js";
import type { AuditLog } from "../audit/audit.js";
import type { OAuthTokenRepository } from "../oauth/oauth.js";
import type { TeamRepository } from "../teams/teams.js";
import { toUserDto, type User, type UserRepository } from "./user.js";

export class UsersService {
  constructor(
    private readonly users: UserRepository,
    private readonly audit: AuditLog,
    private readonly teams: Pick<TeamRepository, "teamsOfUsers">,
    private readonly connections: Pick<OAuthTokenRepository, "countActiveConnections" | "revokeAllForUser">,
    private readonly clock: Clock,
  ) {}

  /** Utilisateurs avec leurs teams et leurs connexions MCP actives, pour l'administration. */
  async list(): Promise<UserDto[]> {
    const users = await this.users.list();
    const ids = users.map((u) => u.id);
    const [teams, connections] = await Promise.all([
      this.teams.teamsOfUsers(ids),
      this.connections.countActiveConnections(ids, this.clock.now()),
    ]);
    return users.map((u) => ({ ...toUserDto(u, teams.get(u.id)), mcpConnections: connections.get(u.id) ?? 0 }));
  }

  /** Coupe toutes les connexions MCP d'un utilisateur : ses assistants devront refaire le consentement. */
  async revokeMcpConnections(actor: User, userId: string): Promise<number> {
    const target = await this.users.findById(userId);
    if (!target) throw notFound("Utilisateur introuvable");
    const revoked = await this.connections.revokeAllForUser(userId, this.clock.now());
    await this.audit.record({
      actorId: actor.id,
      action: "user.mcp_connections_revoked",
      targetType: "user",
      targetId: userId,
      metadata: { connections: revoked },
    });
    return revoked;
  }

  async toDto(user: User): Promise<UserDto> {
    return toUserDto(user, (await this.teams.teamsOfUsers([user.id])).get(user.id));
  }

  async changeRole(actor: User, userId: string, role: Role): Promise<UserDto> {
    const target = await this.users.findById(userId);
    if (!target) throw notFound("Utilisateur introuvable");
    if (target.id === actor.id && role !== "admin") {
      throw badRequest("Un admin ne peut pas retirer son propre rôle admin");
    }
    if (target.role === role) return this.toDto(target);
    const updated = await this.users.update(userId, { role });
    // Redevenu lecteur, il n'a plus droit au connecteur (réservé aux Auteurs) : ses connexions sont coupées.
    const revokedConnections =
      role === "viewer" ? await this.connections.revokeAllForUser(userId, this.clock.now()) : 0;
    await this.audit.record({
      actorId: actor.id,
      action: "user.role_changed",
      targetType: "user",
      targetId: userId,
      metadata: { from: target.role, to: role, revokedConnections },
    });
    return this.toDto(updated);
  }
}
