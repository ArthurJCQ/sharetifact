import type { ArtifactCardDto } from "@sharetifact/shared";
import { and, asc, count, desc, eq, exists, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import type { Database } from "../../../db/client.js";
import { artifactTags, artifactVersions, artifacts, categories, tags, teams, users } from "../../../db/schema.js";
import type { GalleryCriteria, GalleryFacets, GalleryRepository, GalleryResult, GalleryViewer } from "../gallery.js";

/** Artefacts d'une team du demandeur, les siens, et sans team pour un Auteur ; tout pour un admin. */
function visibleTo(viewer: GalleryViewer): SQL | undefined {
  if (viewer.isAdmin) return undefined;
  return or(
    ...(viewer.seesTeamless ? [isNull(artifacts.teamId)] : []),
    eq(artifacts.authorId, viewer.id),
    ...(viewer.teamIds.length ? [inArray(artifacts.teamId, viewer.teamIds)] : []),
  );
}

export class DrizzleGalleryRepository implements GalleryRepository {
  constructor(private readonly db: Database) {}

  async search(criteria: GalleryCriteria): Promise<GalleryResult> {
    const where = and(...this.conditions(criteria));
    const tsQuery = this.tsQuery(criteria.terms);

    const orderBy: SQL[] = {
      updated: [desc(artifacts.updatedAt)],
      recent: [desc(artifacts.createdAt)],
      title: [asc(sql`lower(${artifacts.title})`)],
      relevance: tsQuery
        ? [desc(sql`ts_rank(${artifacts.searchVector}, ${tsQuery})`), desc(artifacts.updatedAt)]
        : [desc(artifacts.updatedAt)],
    }[criteria.sort];

    const [rows, [totalRow]] = await Promise.all([
      this.db
        .select({
          id: artifacts.id,
          title: artifacts.title,
          description: artifacts.description,
          status: artifacts.status,
          createdAt: artifacts.createdAt,
          updatedAt: artifacts.updatedAt,
          categorySlug: categories.slug,
          categoryName: categories.name,
          teamSlug: teams.slug,
          teamName: teams.name,
          authorEmail: users.email,
          authorName: users.name,
          versionNumber: artifactVersions.number,
          versionType: artifactVersions.type,
        })
        .from(artifacts)
        .innerJoin(users, eq(users.id, artifacts.authorId))
        .leftJoin(categories, eq(categories.id, artifacts.categoryId))
        .leftJoin(teams, eq(teams.id, artifacts.teamId))
        .leftJoin(artifactVersions, eq(artifactVersions.id, artifacts.currentVersionId))
        .where(where)
        .orderBy(...orderBy, asc(artifacts.id))
        .limit(criteria.limit)
        .offset(criteria.offset),
      this.db.select({ total: count() }).from(artifacts).where(where),
    ]);

    const tagsByArtifact = await this.tagsOf(rows.map((r) => r.id));
    const items: ArtifactCardDto[] = rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      status: r.status,
      type: r.versionType,
      category: r.categorySlug && r.categoryName ? { slug: r.categorySlug, name: r.categoryName } : null,
      tags: tagsByArtifact.get(r.id) ?? [],
      team: r.teamSlug && r.teamName ? { slug: r.teamSlug, name: r.teamName } : null,
      author: { email: r.authorEmail, name: r.authorName },
      currentVersion: r.versionNumber,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
    return { items, total: totalRow?.total ?? 0 };
  }

  async facets(viewer: GalleryViewer): Promise<GalleryFacets> {
    const published = and(eq(artifacts.status, "published"), visibleTo(viewer))!;
    const [categoryRows, tagRows, [totalRow]] = await Promise.all([
      this.db
        .select({ slug: categories.slug, name: categories.name, count: count(artifacts.id) })
        .from(categories)
        .leftJoin(artifacts, and(eq(artifacts.categoryId, categories.id), published))
        .groupBy(categories.id)
        .orderBy(asc(categories.position), asc(categories.name)),
      this.db
        .select({ slug: tags.slug, name: tags.name, count: count(artifacts.id) })
        .from(tags)
        .innerJoin(artifactTags, eq(artifactTags.tagId, tags.id))
        .innerJoin(artifacts, and(eq(artifacts.id, artifactTags.artifactId), published))
        .groupBy(tags.id)
        .orderBy(desc(count(artifacts.id)), asc(tags.name)),
      this.db.select({ total: count() }).from(artifacts).where(published),
    ]);
    return { categories: categoryRows, tags: tagRows, total: totalRow?.total ?? 0 };
  }

  private conditions(c: GalleryCriteria): SQL[] {
    const conditions: SQL[] = [inArray(artifacts.status, c.statuses)];
    const visible = visibleTo(c.viewer);
    if (visible) conditions.push(visible);
    if (c.authorId) conditions.push(eq(artifacts.authorId, c.authorId));
    if (c.categorySlug) {
      conditions.push(
        exists(
          this.db
            .select({ one: sql`1` })
            .from(categories)
            .where(and(eq(categories.id, artifacts.categoryId), eq(categories.slug, c.categorySlug))),
        ),
      );
    }
    // ET entre les tags : un EXISTS par tag demandé.
    for (const tagSlug of c.tagSlugs) {
      conditions.push(
        exists(
          this.db
            .select({ one: sql`1` })
            .from(artifactTags)
            .innerJoin(tags, eq(tags.id, artifactTags.tagId))
            .where(and(eq(artifactTags.artifactId, artifacts.id), eq(tags.slug, tagSlug))),
        ),
      );
    }
    if (c.type) {
      conditions.push(
        exists(
          this.db
            .select({ one: sql`1` })
            .from(artifactVersions)
            .where(and(eq(artifactVersions.id, artifacts.currentVersionId), eq(artifactVersions.type, c.type))),
        ),
      );
    }
    const tsQuery = this.tsQuery(c.terms);
    if (tsQuery) conditions.push(sql`${artifacts.searchVector} @@ ${tsQuery}`);
    return conditions;
  }

  /** Chaque mot devient un préfixe (« tabl » trouve « tableau »), tous les mots sont requis. */
  private tsQuery(terms: string[]): SQL | undefined {
    if (terms.length === 0) return undefined;
    const expression = terms.map((t) => `${t}:*`).join(" & ");
    return sql`to_tsquery('french', ${expression})`;
  }

  private async tagsOf(ids: string[]): Promise<Map<string, { slug: string; name: string }[]>> {
    const map = new Map<string, { slug: string; name: string }[]>();
    if (ids.length === 0) return map;
    const rows = await this.db
      .select({ artifactId: artifactTags.artifactId, slug: tags.slug, name: tags.name })
      .from(artifactTags)
      .innerJoin(tags, eq(tags.id, artifactTags.tagId))
      .where(inArray(artifactTags.artifactId, ids))
      .orderBy(asc(tags.name));
    for (const r of rows) {
      const list = map.get(r.artifactId) ?? [];
      list.push({ slug: r.slug, name: r.name });
      map.set(r.artifactId, list);
    }
    return map;
  }
}
