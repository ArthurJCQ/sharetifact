import { createHash, randomInt } from "node:crypto";
import type {
  ArtifactDetailDto,
  ArtifactEdit,
  ArtifactStatus,
  ArtifactType,
  ArtifactVersionDto,
  PublishArtifactInput,
  UpdateArtifactInput,
  VersionOrigin,
} from "@sharetifact/shared";
import { MAX_ARTIFACT_BYTES } from "@sharetifact/shared";
import { badRequest, forbidden, notFound, unprocessable } from "../../shared/errors.js";
import type { AuditLog } from "../audit/audit.js";
import type { CategoryRepository } from "../taxonomy/taxonomy.js";
import { matchTeam, type TeamRepository } from "../teams/teams.js";
import type { User } from "../users/user.js";
import {
  type Artifact,
  type ArtifactBuilder,
  type ArtifactRepository,
  type ArtifactVersion,
  type ContentStore,
  type MetadataPatch,
  type NewVersion,
  SOURCE_CONTENT_TYPES,
  SOURCE_EXTENSIONS,
  slugify,
  type TagInput,
} from "./artifacts.js";

export interface ArtifactsServiceDeps {
  artifacts: ArtifactRepository;
  categories: CategoryRepository;
  teams: TeamRepository;
  content: ContentStore;
  builder: ArtifactBuilder;
  audit: AuditLog;
}

export interface WriteResult {
  artifact: Artifact;
  versionCreated: boolean;
}

export interface SearchParams {
  query?: string;
  category?: string;
  tags?: string[];
  mine?: boolean;
  includeArchived?: boolean;
  limit?: number;
}

const ID_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
const ID_LENGTH = 6;

export const canPublish = (user: User) => user.role === "publisher" || user.role === "admin";
export const canEdit = (user: User, artifact: Artifact) =>
  canPublish(user) && (user.role === "admin" || artifact.author.id === user.id);
/**
 * Un admin et l'auteur voient tout ; les autres, le publié d'une team dont ils sont membres,
 * et, pour les Auteurs seulement, le publié sans team (interne : jamais montré aux lecteurs).
 */
const canSee = (user: User, artifact: Artifact, teamIds: string[]) =>
  user.role === "admin" ||
  artifact.author.id === user.id ||
  (artifact.status === "published" && (artifact.team === null ? canPublish(user) : teamIds.includes(artifact.team.id)));

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

/**
 * Publication et versions des artefacts.
 * Règles : une version n'est jamais modifiée ; un contenu identique à la version courante ne crée pas de version ;
 * restaurer crée une nouvelle version ; une compilation qui échoue ne publie rien.
 */
export class ArtifactsService {
  constructor(
    private readonly deps: ArtifactsServiceDeps,
    private readonly config: { appBaseUrl: string },
  ) {}

  // ─── Lecture ────────────────────────────────────────────────────────────

  async get(viewer: User, id: string): Promise<Artifact> {
    const artifact = await this.deps.artifacts.findById(id);
    const teamIds = artifact?.team ? await this.deps.teams.teamIdsOf(viewer.id) : [];
    if (!artifact || !canSee(viewer, artifact, teamIds)) throw notFound("Artefact introuvable");
    return artifact;
  }

  async listVersions(viewer: User, id: string): Promise<ArtifactVersion[]> {
    await this.get(viewer, id);
    return this.deps.artifacts.listVersions(id);
  }

  async getVersion(
    viewer: User,
    id: string,
    number?: number,
  ): Promise<{ artifact: Artifact; version: ArtifactVersion }> {
    const artifact = await this.get(viewer, id);
    if (number === undefined || number === artifact.currentVersion.number) {
      return { artifact, version: artifact.currentVersion };
    }
    const version = await this.deps.artifacts.findVersion(id, number);
    if (!version) throw notFound(`Version ${number} introuvable`);
    return { artifact, version };
  }

  async getSource(viewer: User, id: string, number?: number) {
    const { artifact, version } = await this.getVersion(viewer, id, number);
    return { artifact, version, source: await this.deps.content.get(version.sourcePath) };
  }

  async getRendered(viewer: User, id: string, number?: number) {
    const { version } = await this.getVersion(viewer, id, number);
    return { version, html: await this.deps.content.get(version.renderedPath) };
  }

  async search(viewer: User, params: SearchParams): Promise<Artifact[]> {
    const teamIds = await this.deps.teams.teamIdsOf(viewer.id);
    return this.deps.artifacts.search({
      query: params.query?.trim() || undefined,
      categorySlug: params.category,
      tagSlugs: params.tags?.map(slugify).filter(Boolean),
      authorId: params.mine ? viewer.id : undefined,
      includeArchived: params.includeArchived,
      viewer: { id: viewer.id, isAdmin: viewer.role === "admin", seesTeamless: canPublish(viewer), teamIds },
      limit: Math.min(Math.max(params.limit ?? 20, 1), 100),
    });
  }

  async taxonomy() {
    const [categories, tags, teams] = await Promise.all([
      this.deps.categories.list(),
      this.deps.artifacts.listTags(),
      this.deps.teams.list(),
    ]);
    return {
      categories: categories.map(({ slug, name }) => ({ slug, name })),
      tags,
      teams: teams.map(({ slug, name }) => ({ slug, name })),
    };
  }

  // ─── Écriture ───────────────────────────────────────────────────────────

  async publish(actor: User, input: PublishArtifactInput, origin: VersionOrigin): Promise<WriteResult> {
    this.assertCanPublish(actor);
    const categoryId = await this.resolveCategory(input.category);
    const team = await this.resolveTeam(input.team);
    const id = await this.newId();
    const { version, compat } = await this.storeVersion(id, actor, input.type, input.content, {
      title: input.title,
      note: input.note ?? null,
      origin,
    });

    const artifact = await this.deps.artifacts.create({
      id,
      title: input.title,
      description: input.description ?? null,
      categoryId: categoryId ?? null,
      teamId: team?.id ?? null,
      status: input.status,
      authorId: actor.id,
      tags: normalizeTags(input.tags ?? []),
      compat,
      version,
    });
    await this.deps.audit.record({
      actorId: actor.id,
      action: "artifact.published",
      targetType: "artifact",
      targetId: id,
      metadata: { origin, type: input.type, status: input.status, team: team?.slug ?? null },
    });
    return { artifact, versionCreated: true };
  }

  async update(actor: User, id: string, input: UpdateArtifactInput, origin: VersionOrigin): Promise<WriteResult> {
    const current = await this.getEditable(actor, id);
    const patch: MetadataPatch = {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description ?? null } : {}),
      ...(input.category !== undefined ? { categoryId: await this.resolveCategory(input.category) } : {}),
      ...(input.tags !== undefined ? { tags: normalizeTags(input.tags) } : {}),
    };
    const team = await this.resolveTeam(input.team);
    if (team !== undefined && (team?.id ?? null) !== (current.team?.id ?? null)) patch.teamId = team?.id ?? null;

    const type = input.type ?? current.currentVersion.type;
    let content = input.content;
    if (input.edits) {
      const source = await this.deps.content.get(current.currentVersion.sourcePath);
      content = applyEdits(source, input.edits);
    }
    if (content === undefined && input.type !== undefined && input.type !== current.currentVersion.type) {
      throw badRequest("Changer de type demande aussi un nouveau contenu (content ou edits)");
    }

    const unchanged =
      content === undefined ||
      (sha256(content) === current.currentVersion.sha256 && type === current.currentVersion.type);
    if (unchanged) {
      if (Object.keys(patch).length === 0) return { artifact: current, versionCreated: false };
      const artifact = await this.deps.artifacts.updateMetadata(id, patch);
      await this.recordMetadataChange(actor, id, patch);
      return { artifact, versionCreated: false };
    }

    const { version, compat } = await this.storeVersion(id, actor, type, content!, {
      title: input.title ?? current.title,
      note: input.note ?? null,
      origin,
    });
    const artifact = await this.deps.artifacts.addVersion(id, version, { ...patch, compat });
    await this.deps.audit.record({
      actorId: actor.id,
      action: "artifact.version_created",
      targetType: "artifact",
      targetId: id,
      metadata: { origin, number: artifact.currentVersion.number, mode: input.edits ? "edits" : "content" },
    });
    return { artifact, versionCreated: true };
  }

  /** Crée une nouvelle version avec le contenu d'une ancienne (l'historique reste linéaire). */
  async restore(actor: User, id: string, number: number, note?: string): Promise<WriteResult> {
    const current = await this.getEditable(actor, id);
    const old = await this.deps.artifacts.findVersion(id, number);
    if (!old) throw notFound(`Version ${number} introuvable`);
    if (old.sha256 === current.currentVersion.sha256 && old.type === current.currentVersion.type) {
      return { artifact: current, versionCreated: false };
    }

    const source = await this.deps.content.get(old.sourcePath);
    const artifact = await this.deps.artifacts.addVersion(
      id,
      {
        type: old.type,
        sourcePath: old.sourcePath,
        renderedPath: old.renderedPath,
        sha256: old.sha256,
        sizeBytes: old.sizeBytes,
        note: note ?? `Restauration de la version ${number}`,
        origin: "restore",
        authorId: actor.id,
      },
      { compat: this.deps.builder.analyze(old.type, source) },
    );
    await this.deps.audit.record({
      actorId: actor.id,
      action: "artifact.restored",
      targetType: "artifact",
      targetId: id,
      metadata: { from: number, number: artifact.currentVersion.number },
    });
    return { artifact, versionCreated: true };
  }

  async setStatus(actor: User, id: string, status: ArtifactStatus): Promise<Artifact> {
    const current = await this.getEditable(actor, id);
    if (current.status === status) return current;
    const artifact = await this.deps.artifacts.updateMetadata(id, { status });
    await this.deps.audit.record({
      actorId: actor.id,
      action: "artifact.status_changed",
      targetType: "artifact",
      targetId: id,
      metadata: { from: current.status, to: status },
    });
    return artifact;
  }

  // ─── DTO ────────────────────────────────────────────────────────────────

  /** Lien à partager : la dernière version en pleine page (connexion par lien magique si besoin). */
  shareUrl(id: string): string {
    return `${this.config.appBaseUrl}/r/${id}`;
  }

  url(id: string, version?: number): string {
    return `${this.config.appBaseUrl}/a/${id}${version ? `/v/${version}` : ""}`;
  }

  toDetailDto(artifact: Artifact, viewer: User): ArtifactDetailDto {
    return {
      id: artifact.id,
      title: artifact.title,
      description: artifact.description,
      status: artifact.status,
      category: artifact.category ? { slug: artifact.category.slug, name: artifact.category.name } : null,
      tags: artifact.tags,
      team: artifact.team ? { slug: artifact.team.slug, name: artifact.team.name } : null,
      author: { email: artifact.author.email, name: artifact.author.name },
      currentVersion: artifact.currentVersion.number,
      type: artifact.currentVersion.type,
      compat: artifact.compat,
      createdAt: artifact.createdAt.toISOString(),
      updatedAt: artifact.updatedAt.toISOString(),
      canEdit: canEdit(viewer, artifact),
      url: this.url(artifact.id),
      shareUrl: this.shareUrl(artifact.id),
    };
  }

  toVersionDto(version: ArtifactVersion, artifact: Artifact): ArtifactVersionDto {
    return {
      number: version.number,
      type: version.type,
      note: version.note,
      origin: version.origin,
      author: { email: version.author.email, name: version.author.name },
      buildStatus: version.buildStatus,
      sizeBytes: version.sizeBytes,
      sha256: version.sha256,
      createdAt: version.createdAt.toISOString(),
      isCurrent: version.id === artifact.currentVersion.id,
    };
  }

  // ─── Interne ────────────────────────────────────────────────────────────

  private assertCanPublish(user: User) {
    if (!canPublish(user)) {
      throw forbidden("Publier demande le rôle Auteur. Demandez-le à un administrateur de Sharetifact.");
    }
  }

  private async getEditable(actor: User, id: string): Promise<Artifact> {
    const artifact = await this.get(actor, id);
    if (!canEdit(actor, artifact)) throw forbidden("Seul l'auteur de l'artefact ou un admin peut le modifier");
    return artifact;
  }

  private async resolveCategory(slug: string | null | undefined): Promise<string | null> {
    if (!slug) return null;
    const categories = await this.deps.categories.list();
    const wanted = slugify(slug);
    const found = categories.find((c) => c.slug === wanted || slugify(c.name) === wanted);
    if (!found) {
      throw badRequest(`Catégorie inconnue : « ${slug} ». Catégories : ${categories.map((c) => c.slug).join(", ")}`);
    }
    return found.id;
  }

  private async resolveTeam(input: string | null | undefined) {
    if (input === undefined) return undefined;
    return matchTeam(input, await this.deps.teams.list());
  }

  /** Compile puis dépose la source et le HTML rendu dans le bucket, sous une clé dérivée de l'empreinte. */
  private async storeVersion(
    artifactId: string,
    actor: User,
    type: ArtifactType,
    source: string,
    meta: { title: string; note: string | null; origin: VersionOrigin },
  ): Promise<{ version: NewVersion; compat: Artifact["compat"] }> {
    const sizeBytes = Buffer.byteLength(source, "utf8");
    if (sizeBytes > MAX_ARTIFACT_BYTES) {
      throw unprocessable("too_large", `Le contenu dépasse ${MAX_ARTIFACT_BYTES / 1024 / 1024} Mo`);
    }
    const { html, compat } = await this.deps.builder.build(type, source, meta.title);
    const hash = sha256(source);
    const prefix = `artifacts/${artifactId}/${hash}-${type}`;
    const sourcePath = `${prefix}/source.${SOURCE_EXTENSIONS[type]}`;
    const renderedPath = `${prefix}/index.html`;
    await this.deps.content.put(sourcePath, source, SOURCE_CONTENT_TYPES[type]);
    await this.deps.content.put(renderedPath, html, "text/html; charset=utf-8");
    return {
      version: {
        type,
        sourcePath,
        renderedPath,
        sha256: hash,
        sizeBytes,
        note: meta.note,
        origin: meta.origin,
        authorId: actor.id,
      },
      compat,
    };
  }

  private async newId(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const id = Array.from({ length: ID_LENGTH }, () => ID_ALPHABET[randomInt(ID_ALPHABET.length)]).join("");
      if (!(await this.deps.artifacts.exists(id))) return id;
    }
    throw new Error("Impossible de générer un identifiant d'artefact libre");
  }

  private async recordMetadataChange(actor: User, id: string, patch: MetadataPatch) {
    await this.deps.audit.record({
      actorId: actor.id,
      action: "artifact.metadata_updated",
      targetType: "artifact",
      targetId: id,
      metadata: {
        fields: Object.keys(patch),
        ...(patch.teamId !== undefined ? { teamId: patch.teamId } : {}),
      },
    });
  }
}

/** Tags libres : slug normalisé, doublons retirés, premier libellé conservé. */
export function normalizeTags(names: string[]): TagInput[] {
  const bySlug = new Map<string, TagInput>();
  for (const raw of names) {
    const name = raw.trim();
    const slug = slugify(name);
    if (slug && !bySlug.has(slug)) bySlug.set(slug, { slug, name });
  }
  return [...bySlug.values()];
}

/** Applique des remplacements exacts, dans l'ordre. Chaque texte à remplacer doit apparaître une seule fois. */
export function applyEdits(source: string, edits: ArtifactEdit[]): string {
  let result = source;
  const errors: string[] = [];
  edits.forEach((edit, i) => {
    const first = result.indexOf(edit.old);
    if (first === -1) {
      errors.push(`Edit ${i + 1} : texte à remplacer introuvable dans la version courante (« ${preview(edit.old)} »).`);
      return;
    }
    if (result.indexOf(edit.old, first + 1) !== -1) {
      errors.push(
        `Edit ${i + 1} : texte à remplacer trouvé plusieurs fois (« ${preview(edit.old)} ») ; ajoutez du contexte pour le rendre unique.`,
      );
      return;
    }
    result = result.slice(0, first) + edit.new + result.slice(first + edit.old.length);
  });
  if (errors.length > 0) {
    throw unprocessable("edit_failed", "Les modifications n'ont pas pu être appliquées : rien n'a été publié.", errors);
  }
  return result;
}

function preview(s: string): string {
  const oneLine = s.replace(/\s+/g, " ").trim();
  return oneLine.length > 80 ? `${oneLine.slice(0, 77)}…` : oneLine;
}
