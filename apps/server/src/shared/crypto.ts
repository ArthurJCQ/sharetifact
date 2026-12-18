import { createHmac, randomBytes } from "node:crypto";

/** Jeton opaque à transmettre au client (cookie, lien). 256 bits par défaut. */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/**
 * Empreinte d'un jeton, seule forme stockée en base.
 * HMAC avec le secret applicatif : une fuite de la base ne suffit pas à forger un jeton valide.
 */
export interface TokenHasher {
  hash(token: string): string;
}

export function createTokenHasher(secret: string): TokenHasher {
  return { hash: (token) => createHmac("sha256", secret).update(token).digest("hex") };
}
