import type { CookieOptions } from "express";

export interface SessionCookieConfig {
  name: string;
  secure: boolean;
}

/** En production, le préfixe __Host- impose Secure, Path=/ et aucun Domain. */
export function sessionCookieConfig(production: boolean): SessionCookieConfig {
  return production
    ? { name: "__Host-sharetifact_session", secure: true }
    : { name: "sharetifact_session", secure: false };
}

export function sessionCookieOptions(config: SessionCookieConfig, expires?: Date): CookieOptions {
  return { httpOnly: true, secure: config.secure, sameSite: "lax", path: "/", ...(expires ? { expires } : {}) };
}
