import { GALLERY_PAGE_SIZE, type GalleryFacetsDto, type GalleryPageDto, type GalleryQuery } from "@sharetifact/shared";
import { canPublish } from "../artifacts/artifacts.service.js";
import type { TeamRepository } from "../teams/teams.js";
import type { User } from "../users/user.js";
import type { GalleryCriteria, GalleryRepository, GalleryViewer } from "./gallery.js";
import { toSearchTerms } from "./search-terms.js";

export class GalleryService {
  constructor(
    private readonly repository: GalleryRepository,
    private readonly teams: Pick<TeamRepository, "teamIdsOf">,
  ) {}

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
      viewer: await this.viewer(viewer),
      // Avec une recherche, on trie par pertinence sauf demande contraire.
      sort: query.sort ?? (terms.length > 0 ? "relevance" : "updated"),
      limit: GALLERY_PAGE_SIZE,
      offset: (query.page - 1) * GALLERY_PAGE_SIZE,
    };
    if (criteria.sort === "relevance" && terms.length === 0) criteria.sort = "updated";

    const { items, total } = await this.repository.search(criteria);
    return { items, total, page: query.page, pageSize: GALLERY_PAGE_SIZE };
  }

  async facets(viewer: User): Promise<GalleryFacetsDto> {
    return this.repository.facets(await this.viewer(viewer));
  }

  private async viewer(user: User): Promise<GalleryViewer> {
    const isAdmin = user.role === "admin";
    return {
      id: user.id,
      isAdmin,
      seesTeamless: canPublish(user),
      teamIds: isAdmin ? [] : await this.teams.teamIdsOf(user.id),
    };
  }
}
