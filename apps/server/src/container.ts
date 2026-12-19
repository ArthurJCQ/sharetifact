import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { destination, type Logger, pino } from "pino";
import type { AppDeps } from "./app.js";
import type { Env } from "./config/env.js";
import { createDatabase } from "./db/client.js";
import { sessionCookieConfig } from "./http/cookies.js";
import { FsContentStore } from "./infra/storage/fs-content.store.js";
import { GcsContentStore } from "./infra/storage/gcs-content.store.js";
import { DrizzleArtifactRepository } from "./modules/artifacts/adapters/drizzle-artifact.repository.js";
import { ArtifactsService } from "./modules/artifacts/artifacts.service.js";
import { DefaultArtifactBuilder } from "./modules/artifacts/build/builder.js";
import { S3ContentStore } from "./infra/storage/s3-content.store.js";
import { SmtpMailer } from "./infra/mail/smtp-mailer.js";
import { LogMailer } from "./infra/mail/log-mailer.js";
import { DrizzleAuditLog } from "./modules/audit/adapters/drizzle-audit.log.js";
import { DrizzleMagicLinkRepository, DrizzleSessionRepository } from "./modules/auth/adapters/drizzle.repositories.js";
import { AuthService } from "./modules/auth/auth.service.js";
import {
  DrizzleAuthorizationRequestRepository,
  DrizzleOAuthClientRepository,
  DrizzleOAuthTokenRepository,
} from "./modules/oauth/adapters/drizzle.repositories.js";
import { CONSENT_PATH } from "./modules/oauth/oauth.routes.js";
import { DEFAULT_REDIRECT_URIS, OAuthService } from "./modules/oauth/oauth.service.js";
import { DrizzleDomainRepository } from "./modules/domains/adapters/drizzle-domain.repository.js";
import { DomainsService } from "./modules/domains/domains.service.js";
import { DrizzleGalleryRepository } from "./modules/gallery/adapters/drizzle-gallery.repository.js";
import { GalleryService } from "./modules/gallery/gallery.service.js";
import { DrizzleUploadRepository } from "./modules/uploads/adapters/drizzle-upload.repository.js";
import { UploadsService } from "./modules/uploads/uploads.service.js";
import { DrizzleCategoryRepository } from "./modules/taxonomy/adapters/drizzle-category.repository.js";
import { DrizzleTeamRepository } from "./modules/teams/adapters/drizzle-team.repository.js";
import { TeamsService } from "./modules/teams/teams.service.js";
import { DrizzleUserRepository } from "./modules/users/adapters/drizzle-user.repository.js";
import { UsersService } from "./modules/users/users.service.js";
import { systemClock } from "./shared/clock.js";
import { createTokenHasher } from "./shared/crypto.js";

/** Racine de composition : le seul endroit qui connaît les implémentations concrètes. */
export function buildContainer(env: Env, options: { logToStderr?: boolean } = {}) {
  const logger = createLogger(env, options.logToStderr ? 2 : 1);
  const { db, pool } = createDatabase(env.DATABASE_URL);

  const users = new DrizzleUserRepository(db);
  const audit = new DrizzleAuditLog(db);
  const mailer = env.SMTP_URL
    ? SmtpMailer.fromUrl(env.SMTP_URL, { email: env.MAIL_FROM_EMAIL, name: env.MAIL_FROM_NAME })
    : new LogMailer(logger);
  if (env.NODE_ENV === "production" && !env.S3_BUCKET && !env.GCS_BUCKET) {
    logger.warn({ dir: path.resolve(env.STORAGE_DIR) }, "Contenus stockés sur le disque : montez un volume persistant");
  }

  const hasher = createTokenHasher(env.AUTH_SECRET);
  const categories = new DrizzleCategoryRepository(db);
  const teamRepository = new DrizzleTeamRepository(db);
  const domainRepository = new DrizzleDomainRepository(db);

  const artifacts = new ArtifactsService(
    {
      artifacts: new DrizzleArtifactRepository(db),
      categories,
      teams: teamRepository,
      content: env.S3_BUCKET
        ? new S3ContentStore(env.S3_BUCKET, {
            endpoint: env.S3_ENDPOINT,
            region: env.S3_REGION,
            forcePathStyle: env.S3_FORCE_PATH_STYLE,
          })
        : env.GCS_BUCKET
          ? new GcsContentStore(env.GCS_BUCKET, { universeDomain: env.GCS_UNIVERSE_DOMAIN })
          : new FsContentStore(path.resolve(env.STORAGE_DIR)),
      builder: new DefaultArtifactBuilder(),
      audit,
    },
    { appBaseUrl: env.APP_BASE_URL },
  );

  const oauthTokens = new DrizzleOAuthTokenRepository(db);
  const oauth = new OAuthService(
    {
      clients: new DrizzleOAuthClientRepository(db),
      requests: new DrizzleAuthorizationRequestRepository(db),
      tokens: oauthTokens,
      audit,
      hasher,
      clock: systemClock,
    },
    { consentPath: CONSENT_PATH, allowedRedirectUris: [...DEFAULT_REDIRECT_URIS, ...env.OAUTH_EXTRA_REDIRECT_URIS] },
  );

  const auth = new AuthService(
    {
      users,
      magicLinks: new DrizzleMagicLinkRepository(db),
      sessions: new DrizzleSessionRepository(db),
      allowedDomains: domainRepository,
      teams: teamRepository,
      mailer,
      audit,
      hasher,
      clock: systemClock,
      logger,
    },
    { appBaseUrl: env.APP_BASE_URL, adminEmails: env.ADMIN_EMAILS },
  );

  const here = path.dirname(fileURLToPath(import.meta.url));
  const deps: AppDeps = {
    logger,
    cookie: sessionCookieConfig(env.NODE_ENV === "production"),
    auth,
    users: new UsersService(users, audit, teamRepository, oauthTokens, systemClock),
    teams: new TeamsService({ teams: teamRepository, users, audit }),
    domains: new DomainsService(
      { domains: domainRepository, teams: teamRepository, users, audit },
      { adminEmails: env.ADMIN_EMAILS },
    ),
    categories,
    artifacts,
    uploads: new UploadsService(
      { uploads: new DrizzleUploadRepository(db), hasher, clock: systemClock },
      { appBaseUrl: env.APP_BASE_URL },
    ),
    oauth,
    userRepository: users,
    appBaseUrl: env.APP_BASE_URL,
    gallery: new GalleryService(new DrizzleGalleryRepository(db), teamRepository),
    readiness: async () => {
      await db.execute(sql`select 1`);
    },
    webDistDir: env.WEB_DIST_DIR ?? path.resolve(here, "../../web/dist"),
  };

  return { deps, logger, close: () => pool.end() };
}

/** fd 2 (stderr) pour le mode MCP stdio, où stdout est réservé au protocole. */
function createLogger(env: Env, fd: 1 | 2): Logger {
  if (env.NODE_ENV === "development") {
    return pino({ level: env.LOG_LEVEL, transport: { target: "pino-pretty", options: { destination: fd } } });
  }
  // Format JSON compris par Cloud Logging.
  return pino(
    {
      level: env.LOG_LEVEL,
      messageKey: "message",
      formatters: { level: (label) => ({ severity: label.toUpperCase() }) },
      redact: ["req.headers.cookie", "req.headers.authorization"],
    },
    destination(fd),
  );
}
