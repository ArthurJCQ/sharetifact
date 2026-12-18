import type { Role } from "@sharetifact/shared";
import { badRequest, notFound } from "../../shared/errors.js";
import type { AuditLog } from "../audit/audit.js";
import type { User, UserRepository } from "./user.js";

export class UsersService {
  constructor(
    private readonly users: UserRepository,
    private readonly audit: AuditLog,
  ) {}

  list(): Promise<User[]> {
    return this.users.list();
  }

  async changeRole(actor: User, userId: string, role: Role): Promise<User> {
    const target = await this.users.findById(userId);
    if (!target) throw notFound("Utilisateur introuvable");
    if (target.id === actor.id && role !== "admin") {
      throw badRequest("Un admin ne peut pas retirer son propre rôle admin");
    }
    if (target.role === role) return target;
    const updated = await this.users.update(userId, { role });
    await this.audit.record({
      actorId: actor.id,
      action: "user.role_changed",
      targetType: "user",
      targetId: userId,
      metadata: { from: target.role, to: role },
    });
    return updated;
  }
}
