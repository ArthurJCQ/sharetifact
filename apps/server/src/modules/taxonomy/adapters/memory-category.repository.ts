import type { CategoryDto } from "@sharetifact/shared";
import type { CategoryRepository } from "../taxonomy.js";

export class MemoryCategoryRepository implements CategoryRepository {
  constructor(private readonly rows: CategoryDto[] = []) {}

  async list() {
    return [...this.rows].sort((a, b) => a.position - b.position);
  }
}
