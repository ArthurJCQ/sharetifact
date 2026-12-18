import { describe, expect, it } from "vitest";
import { MemoryUserRepository } from "../users/adapters/memory-user.repository.js";
import { resolveStdioUser } from "./stdio-user.js";

const logger = { info: () => undefined };

describe("resolveStdioUser", () => {
  it("crée le compte en publisher s'il n'existe pas", async () => {
    const users = new MemoryUserRepository();
    const user = await resolveStdioUser(users, "a@example.org", [], logger);
    expect(user).toMatchObject({ email: "a@example.org", role: "publisher" });
    expect(users.rows.size).toBe(1);
  });

  it("crée le compte en admin s'il figure dans ADMIN_EMAILS", async () => {
    const user = await resolveStdioUser(new MemoryUserRepository(), "a@example.org", ["a@example.org"], logger);
    expect(user.role).toBe("admin");
  });

  it("promeut un viewer et garde le rôle d'un publisher ou d'un admin", async () => {
    const users = new MemoryUserRepository();
    const viewer = await users.create({ email: "v@example.org", role: "viewer" });
    const admin = await users.create({ email: "x@example.org", role: "admin" });
    expect((await resolveStdioUser(users, viewer.email, [], logger)).role).toBe("publisher");
    expect(await resolveStdioUser(users, admin.email, [], logger)).toEqual(admin);
  });
});
