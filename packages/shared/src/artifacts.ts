import { z } from "zod";
import { artifactTeamSchema, type TeamRefDto } from "./teams.js";

export const ARTIFACT_STATUSES = ["draft", "published", "archived"] as const;
export type ArtifactStatus = (typeof ARTIFACT_STATUSES)[number];

export const ARTIFACT_TYPES = ["html", "react", "markdown", "svg", "mermaid"] as const;
export type ArtifactType = (typeof ARTIFACT_TYPES)[number];

/** Taille maximale d'une source d'artefact (HTML, JSX, Markdown…). */
export const MAX_ARTIFACT_BYTES = 5 * 1024 * 1024;

export const VERSION_ORIGINS = ["mcp", "upload", "restore"] as const;
export type VersionOrigin = (typeof VERSION_ORIGINS)[number];

export const BUILD_STATUSES = ["pending", "ok", "failed"] as const;
export type BuildStatus = (typeof BUILD_STATUSES)[number];

/** Résultat de l'analyse de compatibilité hors de l'assistant qui a produit l'artefact. */
export interface CompatReport {
  /** Utilise des API fournies par l'assistant (window.claude, sendPrompt, window.storage…) : ne marchera pas ici. */
  dependsOnHostApi: boolean;
  /** Appelle un connecteur ou un outil MCP. */
  dependsOnConnector: boolean;
  /** Hôtes externes chargés qui ne sont pas dans la liste blanche de rendu. */
  externalHosts: string[];
  /** Messages lisibles, prêts à afficher. */
  warnings: string[];
}

export interface PersonDto {
  email: string;
  name: string | null;
}

export interface ArtifactDetailDto {
  id: string;
  title: string;
  description: string | null;
  status: ArtifactStatus;
  category: { slug: string; name: string } | null;
  tags: { slug: string; name: string }[];
  /** Team qui peut voir l'artefact ; null : interne (Auteurs et admins). */
  team: TeamRefDto | null;
  author: PersonDto;
  /** Numéro de la version courante. */
  currentVersion: number;
  /** Type de la version courante. */
  type: ArtifactType;
  compat: CompatReport;
  createdAt: string;
  updatedAt: string;
  /** L'utilisateur courant peut modifier l'artefact (auteur ou admin). */
  canEdit: boolean;
  /** URL absolue de la page lecteur. */
  url: string;
  /** URL absolue à partager : la dernière version en pleine page. */
  shareUrl: string;
}

export interface ArtifactVersionDto {
  number: number;
  type: ArtifactType;
  note: string | null;
  origin: VersionOrigin;
  author: PersonDto;
  buildStatus: BuildStatus;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
  isCurrent: boolean;
}

const content = z
  .string()
  .min(1, "Le contenu est vide")
  .refine((s) => new TextEncoder().encode(s).length <= MAX_ARTIFACT_BYTES, {
    message: `Le contenu dépasse ${MAX_ARTIFACT_BYTES / 1024 / 1024} Mo`,
  });

const tagList = z.array(z.string().trim().min(1).max(40)).max(20);

const metadata = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullish(),
  /** Slug de catégorie, null pour aucune. */
  category: z.string().trim().max(60).nullish(),
  tags: tagList.optional(),
  /** Slug ou nom de team ; null ou absent : interne (Auteurs et admins). */
  team: artifactTeamSchema,
  note: z.string().trim().max(500).optional(),
};

export const publishArtifactSchema = z.object({
  ...metadata,
  type: z.enum(ARTIFACT_TYPES),
  content,
  status: z.enum(["draft", "published"]).default("published"),
});
export type PublishArtifactInput = z.infer<typeof publishArtifactSchema>;

export const artifactEditSchema = z.object({
  old: z.string().min(1, "Le texte à remplacer est vide"),
  new: z.string(),
});
export type ArtifactEdit = z.infer<typeof artifactEditSchema>;

/** Mise à jour : nouvelle version (content ou edits), et/ou métadonnées. */
export const updateArtifactSchema = z
  .object({
    ...metadata,
    title: metadata.title.optional(),
    type: z.enum(ARTIFACT_TYPES).optional(),
    content: content.optional(),
    edits: z.array(artifactEditSchema).min(1).max(100).optional(),
  })
  .refine((v) => !(v.content !== undefined && v.edits !== undefined), {
    message: "Donnez soit content, soit edits, pas les deux",
  });
export type UpdateArtifactInput = z.infer<typeof updateArtifactSchema>;

export const setArtifactStatusSchema = z.object({ status: z.enum(ARTIFACT_STATUSES) });

/** Réponse de publication ou de mise à jour. */
export interface ArtifactWriteResultDto {
  artifact: ArtifactDetailDto;
  /** false si le contenu était identique à la version courante (seules les métadonnées ont changé). */
  versionCreated: boolean;
}
