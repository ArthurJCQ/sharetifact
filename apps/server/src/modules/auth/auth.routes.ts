import { magicLinkRequestSchema } from "@sharetifact/shared";
import express, { type RequestHandler, type Response, Router } from "express";
import { rateLimit } from "express-rate-limit";
import { type SessionCookieConfig, sessionCookieOptions } from "../../http/cookies.js";
import { AppError } from "../../shared/errors.js";
import { escapeHtml } from "../artifacts/build/templates.js";
import type { AuthService } from "./auth.service.js";

/** Routes JSON, montées sous /api/auth. */
export function authApiRoutes(auth: AuthService, cookie: SessionCookieConfig, limiter?: RequestHandler): Router {
  const router = Router();
  const magicLinkLimiter =
    limiter ?? rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false });

  router.post("/magic-link", magicLinkLimiter, async (req, res) => {
    await auth.requestMagicLink(magicLinkRequestSchema.parse(req.body));
    // Même réponse que l'adresse soit autorisée ou non.
    res.status(202).json({ ok: true });
  });

  router.post("/logout", async (req, res) => {
    if (req.sessionToken) await auth.logout(req.sessionToken);
    res.clearCookie(cookie.name, sessionCookieOptions(cookie));
    res.status(204).end();
  });

  return router;
}

/**
 * Routes navigateur, montées sous /auth : cible du lien envoyé par email.
 *
 * Le GET ne consomme pas le lien : les messageries d'entreprise (Safe Links, antivirus,
 * aperçus) ouvrent les liens avant l'utilisateur et brûleraient ce lien à usage unique.
 * Le GET affiche donc une page de confirmation, et seul le POST du bouton ouvre la session.
 */
export function authBrowserRoutes(auth: AuthService, cookie: SessionCookieConfig): Router {
  const router = Router();

  router.get("/callback", (req, res) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    if (!token) {
      res.redirect(303, "/login?error=invalid_link");
      return;
    }
    sendConfirmPage(res, token);
  });

  router.post("/callback", express.urlencoded({ extended: false }), async (req, res) => {
    const token = typeof req.body?.token === "string" ? req.body.token : "";
    try {
      const session = await auth.consumeMagicLink(token);
      res.cookie(cookie.name, session.token, sessionCookieOptions(cookie, session.expiresAt));
      res.redirect(303, session.redirectTo);
    } catch (err) {
      if (err instanceof AppError && err.status === 401) {
        // On garde la page visée (ex. l'artefact partagé) pour la prochaine demande de lien.
        const next = await auth.redirectForMagicLink(token);
        res.redirect(303, `/login?error=invalid_link${next ? `&next=${encodeURIComponent(next)}` : ""}`);
        return;
      }
      throw err;
    }
  });

  return router;
}

function sendConfirmPage(res: Response, token: string) {
  res.setHeader(
    "content-security-policy",
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  res.setHeader("cache-control", "no-store");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("x-robots-tag", "noindex");
  res
    .status(200)
    .type("html")
    .send(
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connexion à Sharetifact</title><style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f5f6f8; color: #001733;
    font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { background: #fff; max-width: 400px; margin: 24px; padding: 32px; border-radius: 20px; border: 1px solid #ececec; box-shadow: 0 8px 24px rgba(0,0,0,.08); text-align: center; }
  h1 { font-size: 1.3em; margin: 0 0 12px; }
  button { margin-top: 16px; width: 100%; padding: 12px 16px; border-radius: 999px; border: 1px solid #d33857; background: #d33857; color: #fff; font-weight: 600; font: inherit; cursor: pointer; }
</style></head><body><main>
  <h1>Connexion à Sharetifact</h1>
  <p>Cliquez sur le bouton pour terminer votre connexion.</p>
  <form method="post" action="/auth/callback">
    <input type="hidden" name="token" value="${escapeHtml(token)}">
    <button type="submit">Se connecter</button>
  </form>
</main></body></html>`,
    );
}
