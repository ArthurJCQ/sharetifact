import type { Logger } from "pino";
import type { User, UserRepository } from "../users/user.js";

/**
 * Compte utilisé par le mode stdio (local uniquement) : créé au besoin, et promu publisher
 * s'il n'est que viewer, pour pouvoir publier sans passer par l'écran d'administration.
 */
export async function resolveStdioUser(
  users: UserRepository,
  email: string,
  adminEmails: readonly string[],
  logger: Pick<Logger, "info">,
): Promise<User> {
  const role = adminEmails.includes(email) ? "admin" : "publisher";
  const existing = await users.findByEmail(email);
  if (!existing) {
    logger.info({ email, role }, "Compte MCP stdio créé");
    return users.create({ email, role });
  }
  if (existing.role === "viewer") {
    logger.info({ email, role }, "Compte MCP stdio promu");
    return users.update(existing.id, { role });
  }
  return existing;
}
