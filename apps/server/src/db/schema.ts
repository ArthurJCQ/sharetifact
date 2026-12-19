import { ARTIFACT_STATUSES, ARTIFACT_TYPES, ROLES } from "@sharetifact/shared";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  customType,
  bigserial,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

/**
 * Texte indexé sans accents : `translate` est immuable, donc utilisable dans une colonne générée,
 * contrairement à l'extension unaccent. La requête est normalisée de la même façon côté serveur.
 */
const unaccented = (column: string) =>
  `translate(lower(coalesce(${column}, '')), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ', 'aaaaaaceeeeiiiinooooouuuuyyoa')`;

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
};

export const userRole = pgEnum("user_role", ROLES);
export const artifactStatus = pgEnum("artifact_status", ARTIFACT_STATUSES);
export const artifactType = pgEnum("artifact_type", ARTIFACT_TYPES);
export const buildStatus = pgEnum("build_status", ["pending", "ok", "failed"]);
export const versionOrigin = pgEnum("version_origin", ["mcp", "upload", "restore"]);

// ─── Identité et accès ──────────────────────────────────────────────────────

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name"),
  role: userRole("role").notNull().default("viewer"),
  ...timestamps,
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
});

/** Reference data seeded once: one row per seed already applied, so later starts do not redo it. */
export const seedMarkers = pgTable("seed_markers", {
  name: text("name").primaryKey(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Email domains allowed to sign in (subdomains included), managed by admins.
 * A domain linked to a team adds new users of that domain to the team at their first sign-in.
 */
export const allowedDomains = pgTable("allowed_domains", {
  domain: text("domain").primaryKey(),
  teamId: uuid("team_id").references((): AnyPgColumn => teams.id, { onDelete: "set null" }),
  ...timestamps,
});

export const magicLinks = pgTable(
  "magic_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    redirectTo: text("redirect_to"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("magic_links_email_idx").on(t.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

// ─── Teams ──────────────────────────────────────────────────────────────────

/** Teams créées par les admins : un artefact lié à une team n'est visible que par ses membres. */
export const teams = pgTable("teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  ...timestamps,
});

export const teamMembers = pgTable(
  "team_members",
  {
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId] }), index("team_members_user_idx").on(t.userId)],
);

// ─── Taxonomie ──────────────────────────────────────────────────────────────

export const categories = pgTable("categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  position: integer("position").notNull().default(0),
  icon: text("icon"),
  ...timestamps,
});

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  ...timestamps,
});

// ─── Artefacts et versions ─────────────────────────────────────────────────

export const artifacts = pgTable(
  "artifacts",
  {
    /** Identifiant court et stable, utilisé dans les URLs et par le MCP. */
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description"),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    status: artifactStatus("status").notNull().default("draft"),
    /** Team qui peut voir l'artefact ; null : interne (Auteurs et admins). Une team utilisée ne peut pas être supprimée. */
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "restrict" }),
    currentVersionId: uuid("current_version_id").references((): AnyPgColumn => artifactVersions.id, {
      onDelete: "set null",
    }),
    /** Résultat de l'analyse de compatibilité hors de l'assistant d'origine. */
    compat: jsonb("compat").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Recherche plein texte de la galerie : titre (poids A) et description (poids B). */
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql.raw(
        `setweight(to_tsvector('french', ${unaccented("title")}), 'A') || setweight(to_tsvector('french', ${unaccented("description")}), 'B')`,
      ),
    ),
  },
  (t) => [
    index("artifacts_category_idx").on(t.categoryId),
    index("artifacts_author_idx").on(t.authorId),
    index("artifacts_team_idx").on(t.teamId),
    index("artifacts_status_updated_idx").on(t.status, t.updatedAt),
    index("artifacts_search_idx").using("gin", t.searchVector),
  ],
);

export const artifactVersions = pgTable(
  "artifact_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    artifactId: text("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    type: artifactType("type").notNull(),
    /** Chemins des objets dans le bucket (source telle que publiée, HTML rendu). */
    sourcePath: text("source_path").notNull(),
    renderedPath: text("rendered_path"),
    sha256: text("sha256").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    buildStatus: buildStatus("build_status").notNull().default("pending"),
    buildErrors: jsonb("build_errors").$type<unknown[]>(),
    note: text("note"),
    origin: versionOrigin("origin").notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ...timestamps,
  },
  (t) => [unique("artifact_versions_number_uq").on(t.artifactId, t.number)],
);

export const artifactTags = pgTable(
  "artifact_tags",
  {
    artifactId: text("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.artifactId, t.tagId] }), index("artifact_tags_tag_idx").on(t.tagId)],
);

// ─── Traçabilité ───────────────────────────────────────────────────────────

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    ...timestamps,
  },
  (t) => [index("audit_log_target_idx").on(t.targetType, t.targetId)],
);

// ─── OAuth 2.1 (connecteur MCP) ────────────────────────────────────────────

export const oauthTokenKind = pgEnum("oauth_token_kind", ["access", "refresh"]);

/** Clients enregistrés par DCR (RFC 7591). `metadata` contient la fiche complète renvoyée au client. */
export const oauthClients = pgTable("oauth_clients", {
  clientId: text("client_id").primaryKey(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull(),
  ...timestamps,
});

/**
 * Demandes d'autorisation : créées par /authorize, approuvées sur l'écran de consentement
 * (le code d'autorisation est alors émis), puis consommées une seule fois par /token.
 */
export const oauthAuthorizationRequests = pgTable(
  "oauth_authorization_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestTokenHash: text("request_token_hash").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    state: text("state"),
    scopes: text("scopes").array().notNull(),
    resource: text("resource"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("oauth_authorization_requests_expires_idx").on(t.expiresAt)],
);

/** Jetons d'accès et de rafraîchissement, stockés sous forme d'empreinte HMAC. Une famille = une connexion. */
export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    kind: oauthTokenKind("kind").notNull(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    familyId: uuid("family_id").notNull(),
    scopes: text("scopes").array().notNull(),
    resource: text("resource"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("oauth_tokens_family_idx").on(t.familyId), index("oauth_tokens_user_idx").on(t.userId)],
);

// ─── Envois en plusieurs morceaux (gros artefacts) ─────────────────────────

export const uploadStatus = pgEnum("upload_status", ["open", "sealed"]);

/**
 * Envoi d'un contenu volumineux, en morceaux (outils MCP) ou par URL signée (curl).
 * Une fois scellé, il sert de source à publish_artifact / update_artifact via son id.
 */
export const uploadSessions = pgTable(
  "upload_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: uploadStatus("status").notNull().default("open"),
    /** Empreinte du jeton de l'URL signée, si l'envoi passe par curl. */
    urlTokenHash: text("url_token_hash").unique(),
    sha256: text("sha256"),
    sizeBytes: integer("size_bytes"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("upload_sessions_expires_idx").on(t.expiresAt)],
);

export const uploadChunks = pgTable(
  "upload_chunks",
  {
    uploadId: uuid("upload_id")
      .notNull()
      .references(() => uploadSessions.id, { onDelete: "cascade" }),
    /** Numéro du morceau, à partir de 1. */
    part: integer("part").notNull(),
    content: text("content").notNull(),
    sha256: text("sha256").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
  },
  (t) => [primaryKey({ columns: [t.uploadId, t.part] })],
);
