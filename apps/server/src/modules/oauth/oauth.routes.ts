import { mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import express, { type Request, type Response, Router } from "express";
import { canPublish } from "../artifacts/artifacts.service.js";
import { escapeHtml } from "../artifacts/build/templates.js";
import type { OAuthService, PendingConsent } from "./oauth.service.js";
import { SCOPES_SUPPORTED } from "./oauth.service.js";

export const CONSENT_PATH = "/oauth/consent";

export interface OAuthRoutesConfig {
  appBaseUrl: string;
  mcpUrl: string;
  /** Désactive les limiteurs du SDK (tests). */
  disableRateLimit?: boolean;
}

/**
 * Points d'entrée OAuth du connecteur MCP : métadonnées (/.well-known/*), /authorize, /token, /register, /revoke
 * (fournis par le SDK MCP), et l'écran de consentement servi par Sharetifact.
 */
export function oauthRoutes(oauth: OAuthService, config: OAuthRoutesConfig): Router {
  const router = Router();
  const rateLimit = config.disableRateLimit ? { rateLimit: false as const } : {};

  router.use(
    mcpAuthRouter({
      provider: oauth,
      issuerUrl: new URL(config.appBaseUrl),
      resourceServerUrl: new URL(config.mcpUrl),
      resourceName: "Sharetifact",
      scopesSupported: SCOPES_SUPPORTED,
      authorizationOptions: rateLimit,
      tokenOptions: rateLimit,
      clientRegistrationOptions: { ...rateLimit, clientSecretExpirySeconds: 0 },
      revocationOptions: rateLimit,
    }),
  );

  router.get(`${CONSENT_PATH}/:token`, async (req, res) => {
    const token = req.params.token!;
    if (!req.user) {
      res.redirect(303, `/login?next=${encodeURIComponent(`${CONSENT_PATH}/${token}`)}`);
      return;
    }
    const pending = await oauth.getPendingConsent(token);
    if (!pending) {
      sendPage(res, 410, expiredPage());
      return;
    }
    sendPage(res, 200, consentPage(pending, req), pending.request.redirectUri);
  });

  router.post(`${CONSENT_PATH}/:token`, express.urlencoded({ extended: false }), async (req, res) => {
    const token = req.params.token!;
    if (!sameOrigin(req, config.appBaseUrl)) {
      res.status(403).type("text/plain").send("Origine refusée");
      return;
    }
    if (!req.user) {
      res.redirect(303, `/login?next=${encodeURIComponent(`${CONSENT_PATH}/${token}`)}`);
      return;
    }
    const approve = req.body?.decision === "approve" && canPublish(req.user);
    const target = approve ? await oauth.approve(token, req.user) : await oauth.deny(token);
    if (!target) {
      sendPage(res, 410, expiredPage());
      return;
    }
    res.redirect(303, target);
  });

  return router;
}

/**
 * Protection CSRF du POST de consentement.
 * Avec `Referrer-Policy: no-referrer` (défaut de helmet), Chrome et Brave envoient `Origin: null`
 * sur un formulaire même s'il est de même origine : on s'appuie alors sur `Sec-Fetch-Site`.
 */
function sameOrigin(req: Request, appBaseUrl: string): boolean {
  const origin = req.get("origin");
  const site = req.get("sec-fetch-site");
  if (origin === "null") return site === "same-origin";
  if (origin) return origin === new URL(appBaseUrl).origin;
  return !site || site === "same-origin";
}

function sendPage(res: Response, status: number, html: string, redirectUri?: string) {
  // Le formulaire redirige vers le client OAuth : form-action doit l'autoriser.
  const formTargets = redirectUri ? ` ${new URL(redirectUri).origin}` : "";
  res.setHeader(
    "content-security-policy",
    `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${formTargets}; frame-ancestors 'none'; base-uri 'none'`,
  );
  res.setHeader("cache-control", "no-store");
  // Sinon le navigateur envoie « Origin: null » au POST du formulaire.
  res.setHeader("referrer-policy", "same-origin");
  res.status(status).type("html").send(html);
}

const STYLE = `<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f5f6f8; color: #3c3c3c;
    font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { background: #fff; max-width: 440px; margin: 24px; padding: 32px; border-radius: 20px; border: 1px solid #ececec; box-shadow: 0 8px 24px rgba(0,0,0,.08); }
  h1 { font-size: 1.3em; margin: 0 0 12px; }
  ul { padding-left: 20px; } code { background: #f1f3f5; padding: 1px 5px; border-radius: 4px; }
  .actions { display: flex; gap: 12px; margin-top: 24px; }
  button { flex: 1; padding: 10px 16px; border-radius: 999px; border: 1px solid #4f46e5; background: #fff; color: #4f46e5; font-weight: 600; font: inherit; cursor: pointer; }
  button.primary { background: #4f46e5; border-color: #4f46e5; color: #fff; }
  .warning { background: #fff8e6; border: 1px solid #f0c36d; padding: 10px 12px; border-radius: 8px; }
  .muted { color: #616e7c; font-size: .9em; }
</style>`;

function layout(title: string, body: string): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title>${STYLE}</head><body><main>${body}</main></body></html>`;
}

function consentPage({ client, request }: PendingConsent, req: Request): string {
  const user = req.user!;
  const clientName = escapeHtml(client.client_name ?? "Une application");
  const redirectHost = escapeHtml(new URL(request.redirectUri).host);
  const allowed = canPublish(user);
  return layout(
    "Autoriser l'accès à Sharetifact",
    `<h1>${clientName} veut accéder à Sharetifact</h1>
    <p>Connecté en tant que <strong>${escapeHtml(user.email)}</strong>.</p>
    <p>Si vous acceptez, ${clientName} pourra, en votre nom :</p>
    <ul>
      <li>publier de nouveaux artefacts et en créer de nouvelles versions ;</li>
      <li>lire les artefacts et leur historique ;</li>
      <li>changer le statut de vos artefacts (brouillon, publié, archivé).</li>
    </ul>
    <p class="muted">Retour vers <code>${redirectHost}</code>. Rappel : ne publiez pas de données confidentielles, chaque auteur est responsable de ce qu'il partage.</p>
    ${
      allowed
        ? ""
        : `<p class="warning">Votre compte n'a pas le rôle <strong>Auteur</strong>, qui est nécessaire pour utiliser le connecteur. Demandez-le à un administrateur de Sharetifact, puis reconnectez le connecteur.</p>`
    }
    <form method="post" class="actions">
      <button type="submit" name="decision" value="deny">Refuser</button>
      ${allowed ? `<button type="submit" name="decision" value="approve" class="primary">Autoriser</button>` : ""}
    </form>`,
  );
}

function expiredPage(): string {
  return layout(
    "Demande expirée",
    `<h1>Cette demande d'autorisation a expiré</h1><p>Elle a déjà été traitée ou a dépassé 10 minutes. Relancez la connexion depuis votre assistant.</p>`,
  );
}
