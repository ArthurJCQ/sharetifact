import { GALLERY_PAGE_SIZE, type GalleryFacetsDto, type GalleryPageDto, type GalleryQuery } from "@sharetifact/shared";
import type { User } from "../users/user.js";
import type { GalleryCriteria, GalleryRepository } from "./gallery.js";
import { toSearchTerms } from "./search-terms.js";

export class GalleryService {
  constructor(private readonly repository: GalleryRepository) {}

  async list(viewer: User, query: GalleryQuery): Promise<GalleryPageDto> {
    const terms = toSearchTerms(query.q);
    const criteria: GalleryCriteria = {
      terms,
      categorySlug: query.category,
      tagSlugs: query.tags,
      type: query.type,
      // La galerie publique ne montre que le publié ; « mes artefacts » ajoute mes brouillons.
      // Les archives n'apparaissent jamais dans la galerie.
      statuses: query.mine ? ["draft", "published"] : ["published"],
      authorId: query.mine ? viewer.id : undefined,
      // Avec une recherche, on trie par pertinence sauf demande contraire.
      sort: query.sort ?? (terms.length > 0 ? "relevance" : "updated"),
      limit: GALLERY_PAGE_SIZE,
      offset: (query.page - 1) * GALLERY_PAGE_SIZE,
    };
    if (criteria.sort === "relevance" && terms.length === 0) criteria.sort = "updated";

    const { items, total } = await this.repository.search(criteria);
    return { items, total, page: query.page, pageSize: GALLERY_PAGE_SIZE };
  }

  facets(): Promise<GalleryFacetsDto> {
    return this.repository.facets();
  }
}
