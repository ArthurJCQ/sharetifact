import type { CompatReport } from "@sharetifact/shared";
import { and, asc, count, desc, eq, exists, ilike, inArray, isNull, max, ne, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database } from "../../../db/client.js";
import { artifacts, artifactTags, artifactVersions, categories, tags, teams, users } from "../../../db/schema.js";
import type {
  Artifact,
  ArtifactRepository,
  ArtifactSearch,
  ArtifactVersion,
  MetadataPatch,
  NewVersion,
  TagInput,
} from "../artifacts.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Executor = Database | Tx;

const versionAuthor = alias(users, "version_author");
const artifactAuthor = alias(users, "artifact_author");

const EMPTY_COMPAT: CompatReport = {
  dependsOnHostApi: false,
  dependsOnConnector: false,
  externalHosts: [],
  warnings: [],
};

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export class DrizzleArtifactRepository implements ArtifactRepository {
  constructor(private readonly db: Database) {}

  async exists(id: string) {
    const [row] = await this.db.select({ id: artifacts.id }).from(artifacts).where(eq(artifacts.id, id)).limit(1);
    return Boolean(row);
  }

  async create(input: Parameters<ArtifactRepository["create"]>[0]) {
    await this.db.transaction(async (tx) => {
      await tx.insert(artifacts).values({
        id: input.id,
        title: input.title,
        description: input.description,
        categoryId: input.categoryId,
        teamId: input.teamId,
        status: input.status,
        authorId: input.authorId,
        compat: input.compat as unknown as Record<string, unknown>,
      });
      const [version] = await tx
        .insert(artifactVersions)
        .values({ ...input.version, artifactId: input.id, number: 1, buildStatus: "ok" })
        .returning({ id: artifactVersions.id });
      await tx.update(artifacts).set({ currentVersionId: version!.id }).where(eq(artifacts.id, input.id));
      await this.replaceTags(tx, input.id, input.tags);
    });
    return (await this.findById(input.id))!;
  }

  async findById(id: string) {
    const [artifact] = await this.hydrate(this.db, eq(artifacts.id, id));
    return artifact ?? null;
  }

  async addVersion(artifactId: string, version: NewVersion, patch: MetadataPatch) {
    await this.db.transaction(async (tx) => {
      // Verrou sur l'artefact : deux mises à jour simultanées obtiennent des numéros distincts.
      await tx.select({ id: artifacts.id }).from(artifacts).where(eq(artifacts.id, artifactId)).for("update");
      const [last] = await tx
        .select({ n: max(artifactVersions.number) })
        .from(artifactVersions)
        .where(eq(artifactVersions.artifactId, artifactId));
      const [inserted] = await tx
        .insert(artifactVersions)
        .values({ ...version, artifactId, number: (last?.n ?? 0) + 1, buildStatus: "ok" })
        .returning({ id: artifactVersions.id });
      await this.applyPatch(tx, artifactId, patch, inserted!.id);
    });
    return (await this.findById(artifactId))!;
  }

  async updateMetadata(artifactId: string, patch: MetadataPatch) {
    await this.db.transaction((tx) => this.applyPatch(tx, artifactId, patch));
    return (await this.findById(artifactId))!;
  }

  async listVersions(artifactId: string) {
    return this.versions(eq(artifactVersions.artifactId, artifactId));
  }

  async findVersion(artifactId: string, number: number) {
    const [version] = await this.versions(
      and(eq(artifactVersions.artifactId, artifactId), eq(artifactVersions.number, number))!,
    );
    return version ?? null;
  }

  async search(params: ArtifactSearch) {
    const conditions: SQL[] = [];
    if (!params.viewer.isAdmin) {
      const { teamIds, seesTeamless } = params.viewer;
      const teamVisible = [
        ...(seesTeamless ? [isNull(artifacts.teamId)] : []),
        ...(teamIds.length ? [inArray(artifacts.teamId, teamIds)] : []),
      ];
      conditions.push(
        or(
          ...(teamVisible.length ? [and(eq(artifacts.status, "published"), or(...teamVisible))] : []),
          eq(artifacts.authorId, params.viewer.id),
        )!,
      );
    }
    if (!params.includeArchived) conditions.push(ne(artifacts.status, "archived"));
    if (params.authorId) conditions.push(eq(artifacts.authorId, params.authorId));
    if (params.categorySlug) conditions.push(eq(categories.slug, params.categorySlug));
    if (params.query) {
      const pattern = `%${escapeLike(params.query)}%`;
      conditions.push(or(ilike(artifacts.title, pattern), ilike(artifacts.description, pattern))!);
    }
    for (const slug of params.tagSlugs ?? []) {
      conditions.push(
        exists(
          this.db
            .select({ one: sql`1` })
            .from(artifactTags)
            .innerJoin(tags, eq(tags.id, artifactTags.tagId))
            .where(and(eq(artifactTags.artifactId, artifacts.id), eq(tags.slug, slug))),
        ),
      );
    }
    return this.hydrate(this.db, conditions.length ? and(...conditions) : undefined, params.limit);
  }

  async listTags() {
    const rows = await this.db
      .select({ slug: tags.slug, name: tags.name, count: count(artifactTags.artifactId) })
      .from(tags)
      .leftJoin(artifactTags, eq(artifactTags.tagId, tags.id))
      .groupBy(tags.id)
      .orderBy(desc(count(artifactTags.artifactId)), asc(tags.slug));
    return rows.map((r) => ({ ...r, count: Number(r.count) }));
  }

  // ─── Interne ────────────────────────────────────────────────────────────

  private async applyPatch(tx: Tx, artifactId: string, patch: MetadataPatch, currentVersionId?: string) {
    const { tags: newTags, compat, ...fields } = patch;
    await tx
      .update(artifacts)
      .set({
        ...fields,
        ...(compat ? { compat: compat as unknown as Record<string, unknown> } : {}),
        ...(currentVersionId ? { currentVersionId } : {}),
        updatedAt: new Date(),
      })
      .where(eq(artifacts.id, artifactId));
    if (newTags) await this.replaceTags(tx, artifactId, newTags);
  }

  private async replaceTags(tx: Tx, artifactId: string, list: TagInput[]) {
    await tx.delete(artifactTags).where(eq(artifactTags.artifactId, artifactId));
    if (list.length === 0) return;
    await tx.insert(tags).values(list).onConflictDoNothing({ target: tags.slug });
    const ids = await tx
      .select({ id: tags.id })
      .from(tags)
      .where(
        inArray(
          tags.slug,
          list.map((t) => t.slug),
        ),
      );
    await tx.insert(artifactTags).values(ids.map(({ id }) => ({ artifactId, tagId: id })));
  }

  private async versions(where: SQL): Promise<ArtifactVersion[]> {
    const rows = await this.db
      .select({
        version: artifactVersions,
        author: { id: versionAuthor.id, email: versionAuthor.email, name: versionAuthor.name },
      })
      .from(artifactVersions)
      .innerJoin(versionAuthor, eq(versionAuthor.id, artifactVersions.authorId))
      .where(where)
      .orderBy(desc(artifactVersions.number));
    return rows.map(({ version, author }) => toVersion(version, author));
  }

  private async hydrate(db: Executor, where: SQL | undefined, limit = 1): Promise<Artifact[]> {
    const rows = await db
      .select({
        artifact: artifacts,
        category: { id: categories.id, slug: categories.slug, name: categories.name },
        team: { id: teams.id, slug: teams.slug, name: teams.name },
        author: { id: artifactAuthor.id, email: artifactAuthor.email, name: artifactAuthor.name },
        version: artifactVersions,
        versionAuthor: { id: versionAuthor.id, email: versionAuthor.email, name: versionAuthor.name },
      })
      .from(artifacts)
      .innerJoin(artifactAuthor, eq(artifactAuthor.id, artifacts.authorId))
      .innerJoin(artifactVersions, eq(artifactVersions.id, artifacts.currentVersionId))
      .innerJoin(versionAuthor, eq(versionAuthor.id, artifactVersions.authorId))
      .leftJoin(categories, eq(categories.id, artifacts.categoryId))
      .leftJoin(teams, eq(teams.id, artifacts.teamId))
      .where(where)
      .orderBy(desc(artifacts.updatedAt))
      .limit(limit);
    if (rows.length === 0) return [];

    const tagRows = await db
      .select({ artifactId: artifactTags.artifactId, slug: tags.slug, name: tags.name })
      .from(artifactTags)
      .innerJoin(tags, eq(tags.id, artifactTags.tagId))
      .where(
        inArray(
          artifactTags.artifactId,
          rows.map((r) => r.artifact.id),
        ),
      )
      .orderBy(asc(tags.slug));

    return rows.map(({ artifact, category, team, author, version, versionAuthor: vAuthor }) => ({
      id: artifact.id,
      title: artifact.title,
      description: artifact.description,
      status: artifact.status,
      category: category?.id ? category : null,
      team: team?.id ? team : null,
      tags: tagRows.filter((t) => t.artifactId === artifact.id).map(({ slug, name }) => ({ slug, name })),
      author,
      currentVersion: toVersion(version, vAuthor),
      compat: { ...EMPTY_COMPAT, ...(artifact.compat as Partial<CompatReport>) },
      createdAt: artifact.createdAt,
      updatedAt: artifact.updatedAt,
    }));
  }
}

function toVersion(
  v: typeof artifactVersions.$inferSelect,
  author: { id: string; email: string; name: string | null },
): ArtifactVersion {
  return {
    id: v.id,
    artifactId: v.artifactId,
    number: v.number,
    type: v.type,
    sourcePath: v.sourcePath,
    renderedPath: v.renderedPath ?? v.sourcePath,
    sha256: v.sha256,
    sizeBytes: v.sizeBytes,
    buildStatus: v.buildStatus,
    note: v.note,
    origin: v.origin,
    author,
    createdAt: v.createdAt,
  };
}
