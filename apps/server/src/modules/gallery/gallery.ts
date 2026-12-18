import type { ArtifactCardDto, ArtifactStatus, ArtifactType, FacetDto, GallerySort } from "@sharetifact/shared";

/**
 * Visibilité des teams : un admin voit tout ; les autres voient les artefacts sans team, ceux de leurs teams,
 * et les leurs.
 */
export interface GalleryViewer {
  id: string;
  isAdmin: boolean;
  teamIds: string[];
}

/** Critères déjà résolus par le service (visibilité comprise) : l'adaptateur n'a plus qu'à les traduire. */
export interface GalleryCriteria {
  /** Mots de recherche, déjà en minuscules et sans accents. */
  terms: string[];
  categorySlug?: string;
  /** L'artefact doit porter tous ces tags. */
  tagSlugs: string[];
  type?: ArtifactType;
  statuses: ArtifactStatus[];
  authorId?: string;
  viewer: GalleryViewer;
  sort: GallerySort;
  limit: number;
  offset: number;
}

export interface GalleryResult {
  items: ArtifactCardDto[];
  total: number;
}

export interface GalleryFacets {
  categories: FacetDto[];
  tags: FacetDto[];
  total: number;
}

export interface GalleryRepository {
  search(criteria: GalleryCriteria): Promise<GalleryResult>;
  /** Compteurs sur les artefacts publiés visibles par le demandeur. */
  facets(viewer: GalleryViewer): Promise<GalleryFacets>;
}
