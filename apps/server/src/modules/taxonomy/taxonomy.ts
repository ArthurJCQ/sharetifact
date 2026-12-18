import type { CategoryDto } from "@sharetifact/shared";

export interface CategoryRepository {
  list(): Promise<CategoryDto[]>;
}
