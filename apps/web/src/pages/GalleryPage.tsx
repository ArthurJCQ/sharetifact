import { ActionButton, Checkbox, ChipGroup, Dropdown, EmptyState, SearchField, SidePanel, Tag } from "../ui";
import {
  ARTIFACT_TYPES,
  type ArtifactCardDto,
  type ArtifactType,
  GALLERY_SORTS,
  type GalleryFacetsDto,
  type GallerySort,
} from "@sharetifact/shared";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../api";
import { ArtifactCard, ArtifactCardSkeleton } from "../components/ArtifactCard";
import { FilterIcon, PlusIcon, SearchOffIcon, SparkIcon } from "../components/icons";
import { TYPE_LABELS } from "../format";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { useSession } from "../session";

const SORT_LABELS: Record<GallerySort, string> = {
  updated: "Mis à jour récemment",
  recent: "Ajoutés récemment",
  title: "Titre (A → Z)",
  relevance: "Pertinence",
};

const ALL = "all";
const TAGS_SHOWN = 12;

/** L'URL est la seule source de vérité des filtres : une vue filtrée se partage par simple lien. */
function useGalleryParams() {
  const [params, setParams] = useSearchParams();
  const tags = useMemo(() => (params.get("tags") ?? "").split(",").filter(Boolean), [params]);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    next.delete("page");
    setParams(next, { replace: true });
  };

  return {
    params,
    q: params.get("q") ?? "",
    category: params.get("category"),
    type: params.get("type") as ArtifactType | null,
    sort: params.get("sort") as GallerySort | null,
    mine: params.get("mine") === "1",
    tags,
    update,
    toggleTag: (slug: string) => {
      const next = tags.includes(slug) ? tags.filter((t) => t !== slug) : [...tags, slug];
      update({ tags: next.join(",") || null });
    },
    /** Efface les filtres, en gardant la vue « Mes artefacts ». */
    clear: (keepMine: boolean) => setParams(new URLSearchParams(keepMine ? { mine: "1" } : {}), { replace: true }),
  };
}

function TagFilters({
  facets,
  selected,
  onToggle,
}: {
  facets: GalleryFacetsDto | null;
  selected: string[];
  onToggle: (slug: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const tags = facets?.tags ?? [];
  const visible = showAll ? tags : tags.slice(0, TAGS_SHOWN);
  if (facets && tags.length === 0) return <p className="muted small">Aucun tag pour l'instant.</p>;
  return (
    <>
      <ul className="tag-filter">
        {visible.map((t) => (
          <li key={t.slug}>
            <Checkbox checked={selected.includes(t.slug)} onChange={() => onToggle(t.slug)}>
              <span className="tag-filter__name">{t.name}</span>
              <span className="count">{t.count}</span>
            </Checkbox>
          </li>
        ))}
      </ul>
      {tags.length > TAGS_SHOWN && (
        <ActionButton variant="link" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Voir moins" : `Voir les ${tags.length} tags`}
        </ActionButton>
      )}
      {selected.length > 1 && <p className="muted small">Artefacts portant tous les tags cochés.</p>}
    </>
  );
}

export function GalleryPage() {
  const { user } = useSession();
  const filters = useGalleryParams();
  const [search, setSearch] = useState(filters.q);
  const debouncedSearch = useDebouncedValue(search);
  const [facets, setFacets] = useState<GalleryFacetsDto | null>(null);
  const [items, setItems] = useState<ArtifactCardDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Sur mobile, les tags passent dans un panneau latéral.
  const [panelOpen, setPanelOpen] = useState(false);

  const canPublish = user?.role === "publisher" || user?.role === "admin";
  const hasFilters = Boolean(filters.q || filters.category || filters.type || filters.tags.length);

  // La saisie met à jour l'URL après une courte pause.
  useEffect(() => {
    if (debouncedSearch !== filters.q) filters.update({ q: debouncedSearch.trim() || null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);

  // Un lien de la barre de navigation (ex. « Galerie ») vide le filtre : la saisie suit.
  useEffect(() => {
    if (!filters.q) setSearch("");
  }, [filters.q]);

  useEffect(() => {
    api.facets().then(setFacets).catch(console.error);
  }, []);

  // Recharge la première page à chaque changement de filtre.
  const queryKey = filters.params.toString();
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPage(1);
    api
      .gallery(new URLSearchParams(queryKey))
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [queryKey]);

  async function loadMore() {
    const next = new URLSearchParams(queryKey);
    next.set("page", String(page + 1));
    setLoading(true);
    try {
      const res = await api.gallery(next);
      setItems((list) => [...list, ...res.items]);
      setPage(page + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const activeSort = filters.sort ?? (filters.q ? "relevance" : "updated");
  const tagName = (slug: string) => facets?.tags.find((t) => t.slug === slug)?.name ?? slug;
  const clearAll = () => {
    setSearch("");
    filters.clear(filters.mine);
  };

  const categoryOptions = [
    { value: ALL, label: "Tout" },
    ...(facets?.categories ?? []).map((c) => ({
      value: c.slug,
      label: (
        <>
          {c.name} <span className="count">{c.count}</span>
        </>
      ),
    })),
  ];

  return (
    <div className="page page--wide gallery">
      <section className="hero" aria-labelledby="gallery-title">
        <div className="hero__text">
          <p className="eyebrow">{filters.mine ? "Mon espace" : "Galerie d'artefacts"}</p>
          <h1 id="gallery-title">{filters.mine ? "Mes artefacts" : "Ce que les équipes construisent"}</h1>
          <p className="hero__subtitle">
            {filters.mine
              ? "Vos publications, brouillons compris. Seul vous voyez vos brouillons."
              : facets
                ? `${facets.total} artefact${facets.total > 1 ? "s" : ""} à explorer : tableaux de bord, outils, schémas, documents…`
                : "Tableaux de bord, outils, schémas, documents…"}
          </p>
        </div>
        <search className="hero__search">
          <SearchField
            aria-label="Rechercher un artefact"
            clearLabel="Effacer la recherche"
            placeholder="Rechercher un titre, une description…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={() => setSearch("")}
          />
        </search>
      </section>

      <div className="gallery__categories">
        <ChipGroup
          aria-label="Catégories"
          options={categoryOptions}
          value={filters.category ?? ALL}
          onValueChange={(v) => filters.update({ category: v === ALL ? null : v })}
        />
      </div>

      <div className="gallery__layout">
        <aside className="gallery__aside" aria-labelledby="tags-title">
          <h2 id="tags-title" className="aside-title">
            Tags
          </h2>
          <TagFilters facets={facets} selected={filters.tags} onToggle={filters.toggleTag} />
        </aside>

        <section className="gallery__results" aria-labelledby="results-title">
          <div className="results-bar">
            <h2 id="results-title" className="results-bar__count" aria-live="polite">
              {loading && items.length === 0 ? "Chargement…" : `${total} résultat${total > 1 ? "s" : ""}`}
            </h2>
            <div className="results-bar__controls">
              <ActionButton
                variant="secondary"
                className="gallery__filters-button"
                iconLeft={<FilterIcon />}
                onClick={() => setPanelOpen(true)}
              >
                {`Tags${filters.tags.length ? ` (${filters.tags.length})` : ""}`}
              </ActionButton>
              <Dropdown
                label="Type"
                className="results-bar__select"
                options={[
                  { value: ALL, label: "Tous les types" },
                  ...ARTIFACT_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] })),
                ]}
                value={filters.type ?? ALL}
                onValueChange={(v) => filters.update({ type: !v || v === ALL ? null : v })}
              />
              <Dropdown
                label="Trier par"
                className="results-bar__select"
                options={GALLERY_SORTS.filter((s) => s !== "relevance" || filters.q).map((s) => ({
                  value: s,
                  label: SORT_LABELS[s],
                }))}
                value={activeSort}
                onValueChange={(v) => filters.update({ sort: v })}
              />
            </div>
          </div>

          {hasFilters && (
            <div className="active-filters" aria-label="Filtres actifs">
              {filters.q && (
                <Tag status="info" onRemove={() => setSearch("")} removeLabel="Retirer la recherche">
                  « {filters.q} »
                </Tag>
              )}
              {filters.type && (
                <Tag
                  status="info"
                  onRemove={() => filters.update({ type: null })}
                  removeLabel="Retirer le filtre de type"
                >
                  {TYPE_LABELS[filters.type]}
                </Tag>
              )}
              {filters.category && (
                <Tag
                  status="info"
                  onRemove={() => filters.update({ category: null })}
                  removeLabel="Retirer le filtre de catégorie"
                >
                  {facets?.categories.find((c) => c.slug === filters.category)?.name ?? filters.category}
                </Tag>
              )}
              {filters.tags.map((slug) => (
                <Tag
                  key={slug}
                  status="info"
                  onRemove={() => filters.toggleTag(slug)}
                  removeLabel={`Retirer le tag ${tagName(slug)}`}
                >
                  # {tagName(slug)}
                </Tag>
              ))}
              <ActionButton variant="link" onClick={clearAll}>
                Tout effacer
              </ActionButton>
            </div>
          )}

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          {!loading &&
            !error &&
            items.length === 0 &&
            (hasFilters ? (
              <EmptyState
                icon={<SearchOffIcon />}
                title="Aucun artefact ne correspond"
                titleRender={<h3 />}
                action={
                  <ActionButton variant="secondary" onClick={clearAll}>
                    Effacer les filtres
                  </ActionButton>
                }
              >
                Essayez une autre recherche ou retirez un filtre.
              </EmptyState>
            ) : (
              <EmptyState
                icon={<SparkIcon />}
                title={filters.mine ? "Vous n'avez rien publié pour l'instant" : "Aucun artefact publié pour l'instant"}
                titleRender={<h3 />}
                action={
                  canPublish && (
                    <ActionButton iconLeft={<PlusIcon />} render={<Link to="/publish" />}>
                      Publier un artefact
                    </ActionButton>
                  )
                }
              >
                {canPublish
                  ? "Publiez depuis une conversation Claude avec le connecteur Sharetifact, ou depuis cette page."
                  : "Revenez bientôt : les premiers artefacts arrivent."}
              </EmptyState>
            ))}

          <div className="grid" aria-busy={loading}>
            {items.map((a) => (
              <ArtifactCard key={a.id} artifact={a} />
            ))}
            {loading && items.length === 0 && Array.from({ length: 6 }, (_, i) => <ArtifactCardSkeleton key={i} />)}
          </div>

          {items.length < total && (
            <div className="center-block">
              <ActionButton variant="secondary" loading={loading} onClick={() => void loadMore()}>
                {`Afficher plus (${total - items.length})`}
              </ActionButton>
            </div>
          )}
        </section>
      </div>

      <SidePanel
        open={panelOpen}
        onOpenChange={setPanelOpen}
        title="Filtrer par tags"
        actions={
          <ActionButton
            onClick={() => setPanelOpen(false)}
          >{`Voir ${total} résultat${total > 1 ? "s" : ""}`}</ActionButton>
        }
      >
        <TagFilters facets={facets} selected={filters.tags} onToggle={filters.toggleTag} />
      </SidePanel>
    </div>
  );
}
