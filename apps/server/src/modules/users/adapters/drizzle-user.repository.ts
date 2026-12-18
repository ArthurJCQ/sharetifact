import { asc, eq } from "drizzle-orm";
import type { Database } from "../../../db/client.js";
import { users } from "../../../db/schema.js";
import type { User, UserRepository } from "../user.js";

export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly db: Database) {}

  async findById(id: string): Promise<User | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return row ?? null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const [row] = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    return row ?? null;
  }

  async create(input: { email: string; role: User["role"] }): Promise<User> {
    const [row] = await this.db.insert(users).values(input).returning();
    if (!row) throw new Error("Création d'utilisateur échouée");
    return row;
  }

  async update(id: string, patch: Partial<Pick<User, "role" | "name" | "lastLoginAt">>): Promise<User> {
    const [row] = await this.db.update(users).set(patch).where(eq(users.id, id)).returning();
    if (!row) throw new Error(`Utilisateur ${id} introuvable`);
    return row;
  }

  list(): Promise<User[]> {
    return this.db.select().from(users).orderBy(asc(users.email));
  }
}
