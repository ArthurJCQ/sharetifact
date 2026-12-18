import type { ArtifactStatus, ArtifactType, BuildStatus, CompatReport, VersionOrigin } from "@sharetifact/shared";

// ─── Entités ───────────────────────────────────────────────────────────────

export interface Person {
  id: string;
  email: string;
  name: string | null;
}

export interface ArtifactVersion {
  id: string;
  artifactId: string;
  number: number;
  type: ArtifactType;
  sourcePath: string;
  renderedPath: string;
  sha256: string;
  sizeBytes: number;
  buildStatus: BuildStatus;
  note: string | null;
  origin: VersionOrigin;
  author: Person;
  createdAt: Date;
}

export interface Artifact {
  id: string;
  title: string;
  description: string | null;
  status: ArtifactStatus;
  category: { id: string; slug: string; name: string } | null;
  tags: { slug: string; name: string }[];
  /** Team qui peut voir l'artefact ; null : interne, visible par les Auteurs et les admins. */
  team: { id: string; slug: string; name: string } | null;
  author: Person;
  currentVersion: ArtifactVersion;
  compat: CompatReport;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Ports ─────────────────────────────────────────────────────────────────

export interface NewVersion {
  type: ArtifactType;
  sourcePath: string;
  renderedPath: string;
  sha256: string;
  sizeBytes: number;
  note: string | null;
  origin: VersionOrigin;
  authorId: string;
}

export interface TagInput {
  slug: string;
  name: string;
}

export interface MetadataPatch {
  title?: string;
  description?: string | null;
  categoryId?: string | null;
  teamId?: string | null;
  status?: ArtifactStatus;
  /** Remplace la liste complète des tags. */
  tags?: TagInput[];
  compat?: CompatReport;
}

export interface ArtifactSearch {
  query?: string;
  categorySlug?: string;
  /** Tous ces tags (ET). */
  tagSlugs?: string[];
  authorId?: string;
  /**
   * Visibilité : un admin voit tout ; les autres voient le publié d'une de leurs teams, le publié sans team
   * s'ils sont Auteurs (seesTeamless), plus tous leurs propres artefacts.
   */
  viewer: { id: string; isAdmin: boolean; seesTeamless: boolean; teamIds: string[] };
  includeArchived?: boolean;
  limit: number;
}

export interface ArtifactRepository {
  exists(id: string): Promise<boolean>;
  /** Crée l'artefact et sa v1 dans une même transaction. */
  create(input: {
    id: string;
    title: string;
    description: string | null;
    categoryId: string | null;
    teamId: string | null;
    status: ArtifactStatus;
    authorId: string;
    tags: TagInput[];
    compat: CompatReport;
    version: NewVersion;
  }): Promise<Artifact>;
  findById(id: string): Promise<Artifact | null>;
  /**
   * Ajoute une version avec le numéro suivant (verrou sur l'artefact), en fait la version courante
   * et applique le patch de métadonnées, dans une même transaction.
   */
  addVersion(artifactId: string, version: NewVersion, patch: MetadataPatch): Promise<Artifact>;
  updateMetadata(artifactId: string, patch: MetadataPatch): Promise<Artifact>;
  listVersions(artifactId: string): Promise<ArtifactVersion[]>;
  findVersion(artifactId: string, number: number): Promise<ArtifactVersion | null>;
  search(params: ArtifactSearch): Promise<Artifact[]>;
  listTags(): Promise<{ slug: string; name: string; count: number }[]>;
}

/** Stockage des contenus (bucket). Les objets sont immuables : put sur une clé existante ne fait rien. */
export interface ContentStore {
  put(key: string, body: string, contentType: string): Promise<void>;
  get(key: string): Promise<string>;
}

export interface BuildOutput {
  html: string;
  compat: CompatReport;
}

/** Transforme une source (HTML, JSX, Markdown…) en page HTML autonome. Lève une erreur 422 si impossible. */
export interface ArtifactBuilder {
  build(type: ArtifactType, source: string, title?: string): Promise<BuildOutput>;
  analyze(type: ArtifactType, source: string): CompatReport;
}

export const SOURCE_EXTENSIONS: Record<ArtifactType, string> = {
  html: "html",
  react: "jsx",
  markdown: "md",
  svg: "svg",
  mermaid: "mmd",
};

export const SOURCE_CONTENT_TYPES: Record<ArtifactType, string> = {
  html: "text/html; charset=utf-8",
  react: "text/jsx; charset=utf-8",
  markdown: "text/markdown; charset=utf-8",
  svg: "image/svg+xml; charset=utf-8",
  mermaid: "text/plain; charset=utf-8",
};

/** Normalise un nom libre en slug (tags). */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}
