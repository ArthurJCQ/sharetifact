import type { CategoryDto } from "@sharetifact/shared";
import { pino } from "pino";
import { createApp } from "../app.js";
import { sessionCookieConfig } from "../http/cookies.js";
import { MemoryAuditLog } from "../modules/audit/adapters/memory-audit.log.js";
import {
  MemoryMagicLinkRepository,
  MemoryMailer,
  MemorySessionRepository,
} from "../modules/auth/adapters/memory.repositories.js";
import { MemoryDomainRepository } from "../modules/domains/adapters/memory-domain.repository.js";
import { DomainsService } from "../modules/domains/domains.service.js";
import { AuthService } from "../modules/auth/auth.service.js";
import { MemoryContentStore } from "../infra/storage/memory-content.store.js";
import { MemoryArtifactRepository } from "../modules/artifacts/adapters/memory-artifact.repository.js";
import { ArtifactsService } from "../modules/artifacts/artifacts.service.js";
import { DefaultArtifactBuilder } from "../modules/artifacts/build/builder.js";
import {
  MemoryAuthorizationRequestRepository,
  MemoryOAuthClientRepository,
  MemoryOAuthTokenRepository,
} from "../modules/oauth/adapters/memory.repositories.js";
import { CONSENT_PATH } from "../modules/oauth/oauth.routes.js";
import { DEFAULT_REDIRECT_URIS, OAuthService } from "../modules/oauth/oauth.service.js";
import {
  MemoryGalleryRepository,
  type MemoryGalleryEntry,
} from "../modules/gallery/adapters/memory-gallery.repository.js";
import { GalleryService } from "../modules/gallery/gallery.service.js";
import { MemoryUploadRepository } from "../modules/uploads/adapters/memory-upload.repository.js";
import { UploadsService } from "../modules/uploads/uploads.service.js";
import { MemoryCategoryRepository } from "../modules/taxonomy/adapters/memory-category.repository.js";
import { MemoryTeamRepository } from "../modules/teams/adapters/memory-team.repository.js";
import { TeamsService } from "../modules/teams/teams.service.js";
import { MemoryUserRepository } from "../modules/users/adapters/memory-user.repository.js";
import { UsersService } from "../modules/users/users.service.js";
import type { Clock } from "../shared/clock.js";
import { createTokenHasher } from "../shared/crypto.js";

export class FakeClock implements Clock {
  constructor(private current = new Date("2026-12-15T10:00:00Z")) {}
  now() {
    return new Date(this.current);
  }
  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export const APP_BASE_URL = "https://sharetifact.test";

export const CATEGORIES: CategoryDto[] = [
  { id: "c1", slug: "produit", name: "Produit", position: 0 },
  { id: "c2", slug: "tech", name: "TECH", position: 2 },
];

/** Construit l'application complète avec des adaptateurs en mémoire. */
export function buildTestContext(opts: { adminEmails?: string[]; galleryEntries?: MemoryGalleryEntry[] } = {}) {
  const logger = pino({ level: "silent" });
  const clock = new FakeClock();
  const users = new MemoryUserRepository();
  const magicLinks = new MemoryMagicLinkRepository();
  const sessions = new MemorySessionRepository();
  const mailer = new MemoryMailer();
  const audit = new MemoryAuditLog();
  const gallery = new MemoryGalleryRepository(opts.galleryEntries ?? [], CATEGORIES);

  const hasher = createTokenHasher("test-secret-test-secret-test-secret!");
  const categories = new MemoryCategoryRepository(CATEGORIES);
  const content = new MemoryContentStore();
  // Le dépôt des teams compte les artefacts du dépôt des artefacts, qui lit les teams : appel différé.
  const teamRepository: MemoryTeamRepository = new MemoryTeamRepository((teamId): number =>
    artifactRepository.countByTeam(teamId),
  );
  const domainRepository = new MemoryDomainRepository(["example.com", "example.org"], teamRepository);
  const artifactRepository: MemoryArtifactRepository = new MemoryArtifactRepository(
    users,
    CATEGORIES,
    () => clock.now(),
    teamRepository,
  );
  const artifacts = new ArtifactsService(
    {
      artifacts: artifactRepository,
      categories,
      teams: teamRepository,
      content,
      builder: new DefaultArtifactBuilder(),
      audit,
    },
    { appBaseUrl: APP_BASE_URL },
  );
  const uploadRepository = new MemoryUploadRepository();
  const uploads = new UploadsService({ uploads: uploadRepository, hasher, clock }, { appBaseUrl: APP_BASE_URL });
  const oauthTokens = new MemoryOAuthTokenRepository();
  const oauth = new OAuthService(
    {
      clients: new MemoryOAuthClientRepository(),
      requests: new MemoryAuthorizationRequestRepository(),
      tokens: oauthTokens,
      audit,
      hasher,
      clock,
    },
    { consentPath: CONSENT_PATH, allowedRedirectUris: DEFAULT_REDIRECT_URIS },
  );

  const auth = new AuthService(
    {
      users,
      magicLinks,
      sessions,
      allowedDomains: domainRepository,
      teams: teamRepository,
      mailer,
      audit,
      hasher,
      clock,
      logger,
    },
    { appBaseUrl: APP_BASE_URL, adminEmails: opts.adminEmails ?? [] },
  );

  const app = createApp({
    logger,
    cookie: sessionCookieConfig(false),
    auth,
    users: new UsersService(users, audit, teamRepository, oauthTokens, clock),
    teams: new TeamsService({ teams: teamRepository, users, audit }),
    domains: new DomainsService(
      { domains: domainRepository, teams: teamRepository, users, audit },
      { adminEmails: opts.adminEmails ?? [] },
    ),
    categories,
    artifacts,
    uploads,
    oauth,
    userRepository: users,
    appBaseUrl: APP_BASE_URL,
    disableOAuthRateLimit: true,
    gallery: new GalleryService(gallery, teamRepository),
    readiness: async () => {},
    magicLinkLimiter: (_req, _res, next) => next(),
  });

  return {
    app,
    auth,
    clock,
    users,
    magicLinks,
    sessions,
    mailer,
    audit,
    artifacts,
    artifactRepository,
    teamRepository,
    domainRepository,
    content,
    oauthTokens,
    gallery,
    uploadRepository,
    uploadsService: uploads,
  };
}

export function tokenFromUrl(url: string): string {
  return new URL(url).searchParams.get("token")!;
}

/** Connecte un utilisateur par le parcours complet et renvoie son cookie de session. */
export async function loginAs(ctx: ReturnType<typeof buildTestContext>, email: string) {
  const { default: request } = await import("supertest");
  await request(ctx.app).post("/api/auth/magic-link").send({ email }).expect(202);
  const token = tokenFromUrl(ctx.mailer.sent.at(-1)!.url);
  const res = await request(ctx.app).post("/auth/callback").type("form").send({ token }).expect(303);
  const cookie = res.headers["set-cookie"]![0]!.split(";")[0]!;
  const user = (await ctx.users.findByEmail(email))!;
  return { cookie, user };
}
