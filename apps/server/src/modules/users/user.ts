import type { Role, TeamRefDto, UserDto } from "@sharetifact/shared";

export interface User {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  createdAt: Date;
  lastLoginAt: Date | null;
}

export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  create(input: { email: string; role: Role }): Promise<User>;
  update(id: string, patch: Partial<Pick<User, "role" | "name" | "lastLoginAt">>): Promise<User>;
  list(): Promise<User[]>;
}

export function toUserDto(user: User, teams: TeamRefDto[] = []): UserDto {
  return { id: user.id, email: user.email, name: user.name, role: user.role, teams };
}
