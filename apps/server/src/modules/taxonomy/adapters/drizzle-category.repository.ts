import { asc } from "drizzle-orm";
import type { Database } from "../../../db/client.js";
import { categories } from "../../../db/schema.js";
import type { CategoryRepository } from "../taxonomy.js";

export class DrizzleCategoryRepository implements CategoryRepository {
  constructor(private readonly db: Database) {}

  list() {
    return this.db
      .select({ id: categories.id, slug: categories.slug, name: categories.name, position: categories.position })
      .from(categories)
      .orderBy(asc(categories.position), asc(categories.name));
  }
}
