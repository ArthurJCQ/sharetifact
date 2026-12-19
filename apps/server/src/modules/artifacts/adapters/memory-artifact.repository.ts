import { randomUUID } from "node:crypto";
import type { CategoryDto, CompatReport } from "@sharetifact/shared";
import type { TeamRepository } from "../../teams/teams.js";
import type { UserRepository } from "../../users/user.js";
import type {
  Artifact,
  ArtifactRepository,
  ArtifactSearch,
  ArtifactVersion,
  MetadataPatch,
  NewVersion,
  Person,
  TagInput,
} from "../artifacts.js";

interface Row {
  id: string;
  title: string;
  description: string | null;
  categoryId: string | null;
  teamId: string | null;
  status: Artifact["status"];
  authorId: string;
  tags: TagInput[];
  compat: CompatReport;
  currentVersionId: string;
  createdAt: Date;
  updatedAt: Date;
}

type VersionRow = Omit<ArtifactVersion, "author"> & { authorId: string };

/** Implémentation en mémoire, pour les tests. */
export class MemoryArtifactRepository implements ArtifactRepository {
  readonly rows = new Map<string, Row>();
  readonly versions: VersionRow[] = [];

  constructor(
    private readonly users: UserRepository,
    private readonly categories: CategoryDto[],
    private readonly now: () => Date = () => new Date(),
    private readonly teams?: Pick<TeamRepository, "findById">,
  ) {}

  /** Nombre d'artefacts liés à une team (pour la suppression de team). */
  countByTeam(teamId: string): number {
    return [...this.rows.values()].filter((r) => r.teamId === teamId).length;
  }

  async exists(id: string) {
    return this.rows.has(id);
  }

  async create(input: Parameters<ArtifactRepository["create"]>[0]) {
    const version = this.insertVersion(input.id, input.version);
    const now = this.now();
    this.rows.set(input.id, {
      id: input.id,
      title: input.title,
      description: input.description,
      categoryId: input.categoryId,
      teamId: input.teamId,
      status: input.status,
      authorId: input.authorId,
      tags: input.tags,
      compat: input.compat,
      currentVersionId: version.id,
      createdAt: now,
      updatedAt: now,
    });
    return (await this.findById(input.id))!;
  }

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? this.hydrate(row) : null;
  }

  async addVersion(artifactId: string, input: NewVersion, patch: MetadataPatch) {
    const version = this.insertVersion(artifactId, input);
    this.patch(artifactId, { ...patch }, version.id);
    return (await this.findById(artifactId))!;
  }

  async updateMetadata(artifactId: string, patch: MetadataPatch) {
    this.patch(artifactId, patch);
    return (await this.findById(artifactId))!;
  }

  async listVersions(artifactId: string) {
    const rows = this.versions.filter((v) => v.artifactId === artifactId).sort((a, b) => b.number - a.number);
    return Promise.all(rows.map((v) => this.hydrateVersion(v)));
  }

  async findVersion(artifactId: string, number: number) {
    const row = this.versions.find((v) => v.artifactId === artifactId && v.number === number);
    return row ? this.hydrateVersion(row) : null;
  }

  async search(params: ArtifactSearch) {
    const q = params.query?.toLowerCase();
    const category = params.categorySlug ? this.categories.find((c) => c.slug === params.categorySlug) : undefined;
    const rows = [...this.rows.values()]
      .filter(
        (r) =>
          params.viewer.isAdmin ||
          r.authorId === params.viewer.id ||
          (r.status === "published" &&
            (r.teamId === null ? params.viewer.seesTeamless : params.viewer.teamIds.includes(r.teamId))),
      )
      .filter((r) => params.includeArchived || r.status !== "archived")
      .filter((r) => !params.authorId || r.authorId === params.authorId)
      .filter((r) => !params.categorySlug || (category && r.categoryId === category.id))
      .filter((r) => (params.tagSlugs ?? []).every((t) => r.tags.some((tag) => tag.slug === t)))
      .filter((r) => !q || r.title.toLowerCase().includes(q) || (r.description ?? "").toLowerCase().includes(q))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, params.limit);
    return Promise.all(rows.map((r) => this.hydrate(r)));
  }

  async listTags() {
    const counts = new Map<string, { slug: string; name: string; count: number }>();
    for (const row of this.rows.values()) {
      for (const tag of row.tags) {
        const entry = counts.get(tag.slug) ?? { ...tag, count: 0 };
        entry.count++;
        counts.set(tag.slug, entry);
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug));
  }

  private insertVersion(artifactId: string, input: NewVersion): VersionRow {
    const number = Math.max(0, ...this.versions.filter((v) => v.artifactId === artifactId).map((v) => v.number)) + 1;
    const row: VersionRow = {
      ...input,
      id: randomUUID(),
      artifactId,
      number,
      buildStatus: "ok",
      createdAt: this.now(),
    };
    this.versions.push(row);
    return row;
  }

  private patch(artifactId: string, patch: MetadataPatch, currentVersionId?: string) {
    const row = this.rows.get(artifactId);
    if (!row) throw new Error(`Artefact ${artifactId} introuvable`);
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    this.rows.set(artifactId, {
      ...row,
      ...defined,
      ...(currentVersionId ? { currentVersionId } : {}),
      updatedAt: this.now(),
    });
  }

  private async person(id: string): Promise<Person> {
    const user = await this.users.findById(id);
    if (!user) throw new Error(`Utilisateur ${id} introuvable`);
    return { id: user.id, email: user.email, name: user.name };
  }

  private async hydrateVersion({ authorId, ...v }: VersionRow): Promise<ArtifactVersion> {
    return { ...v, author: await this.person(authorId) };
  }

  private async hydrate(row: Row): Promise<Artifact> {
    const category = this.categories.find((c) => c.id === row.categoryId);
    const version = this.versions.find((v) => v.id === row.currentVersionId)!;
    const team = row.teamId ? await this.teams?.findById(row.teamId) : null;
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      status: row.status,
      category: category ? { id: category.id, slug: category.slug, name: category.name } : null,
      tags: row.tags,
      team: team ? { id: team.id, slug: team.slug, name: team.name } : null,
      author: await this.person(row.authorId),
      currentVersion: await this.hydrateVersion(version),
      compat: row.compat,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
