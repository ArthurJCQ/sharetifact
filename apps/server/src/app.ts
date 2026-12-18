import "./http/types.js";
import fs from "node:fs";
import path from "node:path";
import cookieParser from "cookie-parser";
import express, { type Express, type RequestHandler } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import type { SessionCookieConfig } from "./http/cookies.js";
import { loadSession } from "./http/middlewares/auth.js";
import { errorHandler } from "./http/middlewares/error-handler.js";
import { artifactsRoutes, artifactsShareRoutes } from "./modules/artifacts/artifacts.routes.js";
import type { ArtifactsService } from "./modules/artifacts/artifacts.service.js";
import { authApiRoutes, authBrowserRoutes } from "./modules/auth/auth.routes.js";
import type { AuthService } from "./modules/auth/auth.service.js";
import type { GalleryService } from "./modules/gallery/gallery.service.js";
import { galleryRoutes } from "./modules/gallery/gallery.routes.js";
import type { CategoryRepository } from "./modules/taxonomy/taxonomy.js";
import { mcpRoutes } from "./modules/mcp/mcp.routes.js";
import { oauthRoutes } from "./modules/oauth/oauth.routes.js";
import type { OAuthService } from "./modules/oauth/oauth.service.js";
import { uploadsRoutes } from "./modules/uploads/uploads.routes.js";
import type { UploadsService } from "./modules/uploads/uploads.service.js";
import { taxonomyRoutes } from "./modules/taxonomy/taxonomy.routes.js";
import { domainsRoutes } from "./modules/domains/domains.routes.js";
import type { DomainsService } from "./modules/domains/domains.service.js";
import { teamsRoutes } from "./modules/teams/teams.routes.js";
import type { TeamsService } from "./modules/teams/teams.service.js";
import type { UserRepository } from "./modules/users/user.js";
import { usersRoutes } from "./modules/users/users.routes.js";
import type { UsersService } from "./modules/users/users.service.js";
import { notFound } from "./shared/errors.js";

export interface AppDeps {
  logger: Logger;
  cookie: SessionCookieConfig;
  auth: AuthService;
  users: UsersService;
  teams: TeamsService;
  domains: DomainsService;
  categories: CategoryRepository;
  artifacts: ArtifactsService;
  uploads: UploadsService;
  /** Serveur d'autorisation du connecteur MCP. */
  oauth: OAuthService;
  userRepository: UserRepository;
  /** URL publique de l'app : issuer OAuth et base de l'URL MCP. */
  appBaseUrl: string;
  /** Désactive les limiteurs du SDK OAuth (tests). */
  disableOAuthRateLimit?: boolean;
  gallery: GalleryService;
  /** Vérifie les dépendances (base…) pour /ready. */
  readiness: () => Promise<void>;
  /** Dossier du front compilé, servi en production. */
  webDistDir?: string;
  /** Remplace le limiteur de débit (tests). */
  magicLinkLimiter?: RequestHandler;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // Derrière un seul reverse proxy HTTPS (Caddy, Traefik, nginx…)

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.get("/ready", async (_req, res) => {
    await deps.readiness();
    res.json({ ok: true });
  });

  app.use(
    pinoHttp({
      logger: deps.logger,
      autoLogging: { ignore: (req) => req.url === "/health" },
      // Le lien magique porte son jeton dans l'URL : on ne le journalise jamais.
      serializers: {
        req: (req: { id: unknown; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url.replace(/([?&]token=)[^&]*/, "$1[masqué]"),
        }),
      },
    }),
  );
  app.use(helmet());
  // Les sources d'artefacts peuvent peser jusqu'à 5 Mo (davantage une fois échappées en JSON).
  app.use(["/api/artifacts", "/mcp"], express.json({ limit: "12mb" }));
  const json = express.json({ limit: "1mb" });
  // Les URL d'envoi signées reçoivent un corps brut (voir uploads.routes.ts).
  app.use((req, res, next) => (req.path.startsWith("/api/uploads/") ? next() : json(req, res, next)));
  app.use(cookieParser());
  app.use(loadSession(deps.auth, deps.cookie));

  // Connecteur MCP : OAuth 2.1 (/.well-known/*, /authorize, /token, /register, /revoke, /oauth/consent) et /mcp.
  const mcpUrl = `${deps.appBaseUrl}/mcp`;
  app.use(
    oauthRoutes(deps.oauth, { appBaseUrl: deps.appBaseUrl, mcpUrl, disableRateLimit: deps.disableOAuthRateLimit }),
  );
  app.use(
    mcpRoutes({
      artifacts: deps.artifacts,
      uploads: deps.uploads,
      users: deps.userRepository,
      verifier: deps.oauth,
      mcpUrl,
    }),
  );

  const api = express.Router();
  api.use("/auth", authApiRoutes(deps.auth, deps.cookie, deps.magicLinkLimiter));
  api.use(usersRoutes(deps.users));
  api.use(teamsRoutes(deps.teams));
  api.use(domainsRoutes(deps.domains));
  api.use(taxonomyRoutes(deps.categories));
  api.use(artifactsRoutes(deps.artifacts));
  api.use(uploadsRoutes(deps.uploads));
  api.use(galleryRoutes(deps.gallery));
  api.use(() => {
    throw notFound("Route inconnue");
  });
  app.use("/api", api);
  app.use("/auth", authBrowserRoutes(deps.auth, deps.cookie));
  app.use("/r", artifactsShareRoutes(deps.artifacts));

  if (deps.webDistDir && fs.existsSync(deps.webDistDir)) {
    const indexHtml = path.join(deps.webDistDir, "index.html");
    app.use(express.static(deps.webDistDir, { index: false, maxAge: "1h" }));
    // Toute autre route est gérée par le routeur de la SPA.
    app.get(/^(?!\/(api|auth|r)\/).*/, (_req, res) => {
      res.setHeader("cache-control", "no-cache");
      res.sendFile(indexHtml);
    });
  }

  app.use(errorHandler);
  return app;
}
