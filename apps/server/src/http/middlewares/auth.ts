import type { Role } from "@sharetifact/shared";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { AuthService } from "../../modules/auth/auth.service.js";
import { forbidden, unauthorized } from "../../shared/errors.js";
import type { SessionCookieConfig } from "../cookies.js";

/** Charge l'utilisateur à partir du cookie de session, sans rien exiger. */
export function loadSession(auth: AuthService, cookie: SessionCookieConfig): RequestHandler {
  return async (req, _res, next) => {
    const token: unknown = req.cookies?.[cookie.name];
    if (typeof token === "string" && token.length > 0) {
      const user = await auth.authenticate(token);
      if (user) {
        req.user = user;
        req.sessionToken = token;
      }
    }
    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) throw unauthorized();
  next();
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) throw unauthorized();
    if (!roles.includes(req.user.role)) throw forbidden();
    next();
  };
}
