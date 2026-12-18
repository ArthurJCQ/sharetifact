import { randomUUID } from "node:crypto";
import type { User, UserRepository } from "../user.js";

/** Implémentation en mémoire, pour les tests. */
export class MemoryUserRepository implements UserRepository {
  readonly rows = new Map<string, User>();

  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }

  async findByEmail(email: string) {
    return [...this.rows.values()].find((u) => u.email === email) ?? null;
  }

  async create(input: { email: string; role: User["role"] }) {
    const user: User = { id: randomUUID(), name: null, createdAt: new Date(), lastLoginAt: null, ...input };
    this.rows.set(user.id, user);
    return user;
  }

  async update(id: string, patch: Partial<Pick<User, "role" | "name" | "lastLoginAt">>) {
    const user = this.rows.get(id);
    if (!user) throw new Error(`Utilisateur ${id} introuvable`);
    const updated = { ...user, ...patch };
    this.rows.set(id, updated);
    return updated;
  }

  async list() {
    return [...this.rows.values()].sort((a, b) => a.email.localeCompare(b.email));
  }
}
