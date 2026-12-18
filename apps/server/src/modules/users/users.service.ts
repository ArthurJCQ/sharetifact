import type { Role, UserDto } from "@sharetifact/shared";
import { badRequest, notFound } from "../../shared/errors.js";
import type { AuditLog } from "../audit/audit.js";
import type { TeamRepository } from "../teams/teams.js";
import { toUserDto, type User, type UserRepository } from "./user.js";

export class UsersService {
  constructor(
    private readonly users: UserRepository,
    private readonly audit: AuditLog,
    private readonly teams: Pick<TeamRepository, "teamsOfUsers">,
  ) {}

  /** Utilisateurs avec leurs teams, pour l'administration. */
  async list(): Promise<UserDto[]> {
    const users = await this.users.list();
    const teams = await this.teams.teamsOfUsers(users.map((u) => u.id));
    return users.map((u) => toUserDto(u, teams.get(u.id)));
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
    await this.audit.record({
      actorId: actor.id,
      action: "user.role_changed",
      targetType: "user",
      targetId: userId,
      metadata: { from: target.role, to: role },
    });
    return this.toDto(updated);
  }
}
