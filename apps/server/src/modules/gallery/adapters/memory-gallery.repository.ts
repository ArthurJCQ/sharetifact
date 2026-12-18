import type { ArtifactCardDto, FacetDto } from "@sharetifact/shared";
import type { GalleryCriteria, GalleryFacets, GalleryRepository, GalleryResult, GalleryViewer } from "../gallery.js";
import { unaccent } from "../search-terms.js";

export interface MemoryGalleryEntry extends ArtifactCardDto {
  authorId: string;
  /** Identifiant de la team (team porte le slug et le nom). */
  teamId?: string | null;
}

const visibleTo = (e: MemoryGalleryEntry, v: GalleryViewer) =>
  v.isAdmin || e.authorId === v.id || (e.teamId ? v.teamIds.includes(e.teamId) : v.seesTeamless);

/** Implémentation en mémoire, pour les tests HTTP. La sémantique SQL est testée sur Postgres. */
export class MemoryGalleryRepository implements GalleryRepository {
  constructor(
    readonly entries: MemoryGalleryEntry[] = [],
    private readonly categories: { slug: string; name: string }[] = [],
  ) {}

  async search(c: GalleryCriteria): Promise<GalleryResult> {
    const matches = this.entries.filter(
      (e) =>
        c.statuses.includes(e.status) &&
        visibleTo(e, c.viewer) &&
        (!c.authorId || e.authorId === c.authorId) &&
        (!c.categorySlug || e.category?.slug === c.categorySlug) &&
        c.tagSlugs.every((slug) => e.tags.some((t) => t.slug === slug)) &&
        (!c.type || e.type === c.type) &&
        c.terms.every((term) => unaccent(`${e.title} ${e.description ?? ""}`).includes(term)),
    );
    const sorted = [...matches].sort((a, b) => {
      if (c.sort === "title") return a.title.localeCompare(b.title);
      if (c.sort === "recent") return b.createdAt.localeCompare(a.createdAt);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    const items = sorted
      .slice(c.offset, c.offset + c.limit)
      .map(({ authorId: _authorId, teamId: _teamId, ...card }) => card);
    return { items, total: matches.length };
  }

  async facets(viewer: GalleryViewer): Promise<GalleryFacets> {
    const published = this.entries.filter((e) => e.status === "published" && visibleTo(e, viewer));
    const tagCounts = new Map<string, FacetDto>();
    for (const e of published) {
      for (const t of e.tags) {
        const facet = tagCounts.get(t.slug) ?? { ...t, count: 0 };
        facet.count += 1;
        tagCounts.set(t.slug, facet);
      }
    }
    return {
      categories: this.categories.map((c) => ({
        slug: c.slug,
        name: c.name,
        count: published.filter((e) => e.category?.slug === c.slug).length,
      })),
      tags: [...tagCounts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      total: published.length,
    };
  }
}
