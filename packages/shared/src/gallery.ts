import { z } from "zod";
import { ARTIFACT_TYPES, type ArtifactStatus, type ArtifactType, type PersonDto } from "./artifacts.js";
import type { TeamRefDto } from "./teams.js";

export const GALLERY_SORTS = ["updated", "recent", "title", "relevance"] as const;
export type GallerySort = (typeof GALLERY_SORTS)[number];

export const GALLERY_PAGE_SIZE = 24;

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{1,60}$/, "Identifiant invalide");

/** Paramètres de la galerie, tels qu'ils apparaissent dans l'URL (?q=…&category=…&tags=a,b). */
export const galleryQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: slug.optional(),
  tags: z
    .string()
    .optional()
    .transform((v) => (v ? [...new Set(v.split(",").map((s) => s.trim().toLowerCase()))].filter(Boolean) : []))
    .pipe(z.array(slug).max(10, "10 tags au maximum")),
  type: z.enum(ARTIFACT_TYPES).optional(),
  sort: z.enum(GALLERY_SORTS).optional(),
  /** Ne montrer que mes artefacts (brouillons compris). */
  mine: z
    .enum(["1", "true", "0", "false"])
    .optional()
    .transform((v) => v === "1" || v === "true"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type GalleryQueryInput = z.input<typeof galleryQuerySchema>;
export type GalleryQuery = z.output<typeof galleryQuerySchema>;

export interface ArtifactCardDto {
  id: string;
  title: string;
  description: string | null;
  status: ArtifactStatus;
  /** Type de la version courante, null si aucune version. */
  type: ArtifactType | null;
  category: { slug: string; name: string } | null;
  tags: { slug: string; name: string }[];
  /** Team qui peut voir l'artefact ; null : interne (Auteurs et admins). */
  team: TeamRefDto | null;
  author: PersonDto;
  currentVersion: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface GalleryPageDto {
  items: ArtifactCardDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface FacetDto {
  slug: string;
  name: string;
  count: number;
}

/** Compteurs pour les filtres : artefacts publiés par catégorie et par tag. */
export interface GalleryFacetsDto {
  categories: FacetDto[];
  tags: FacetDto[];
  total: number;
}
