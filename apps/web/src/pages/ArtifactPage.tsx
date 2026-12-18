import {
  ActionButton,
  Badge,
  type BadgeStatus,
  Breadcrumb,
  BreadcrumbItem,
  DropdownMenu,
  Dropdown,
  DropdownMenuItem,
  EmptyState,
  IconButton,
  InformationBanner,
  MessageModal,
  SidePanel,
  Tag,
  useToast,
} from "../ui";
import type { ArtifactDetailDto, ArtifactStatus, ArtifactVersionDto, TeamDto } from "@sharetifact/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, HttpError } from "../api";
import {
  ArchiveIcon,
  DraftIcon,
  EditIcon,
  ExpandIcon,
  ExternalIcon,
  EyeIcon,
  HistoryIcon,
  LinkIcon,
  LockIcon,
  MoreIcon,
} from "../components/icons";
import { PageLoading } from "../components/PageLoading";
import { formatDate, personName, relativeDate, TYPE_LABELS } from "../format";
import { useSession } from "../session";

/** Valeur du sélecteur de visibilité pour « pas de team ». */
const EVERYONE = "__everyone__";

const STATUS: Record<ArtifactStatus, { label: string; badge: BadgeStatus }> = {
  draft: { label: "Brouillon", badge: "warning" },
  published: { label: "Publié", badge: "positive" },
  archived: { label: "Archivé", badge: "inactive" },
};

const ORIGIN_LABELS: Partial<Record<ArtifactVersionDto["origin"], string>> = {
  mcp: "depuis un assistant",
  restore: "restauration",
};

export function ArtifactPage() {
  const { id = "", version } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useSession();
  const isAdmin = user?.role === "admin";
  const [teams, setTeams] = useState<TeamDto[]>([]);
  const frameWrapper = useRef<HTMLDivElement>(null);
  const [artifact, setArtifact] = useState<ArtifactDetailDto | null>(null);
  const [versions, setVersions] = useState<ArtifactVersionDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [a, v] = await Promise.all([api.artifact(id), api.versions(id)]);
      setArtifact(a);
      setVersions(v);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) setNotFound(true);
      else setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (isAdmin) api.teams().then(setTeams).catch(console.error);
  }, [isAdmin]);

  if (notFound) {
    return (
      <EmptyState
        className="page-empty"
        title="Artefact introuvable"
        titleRender={<h1 />}
        action={
          <ActionButton variant="secondary" render={<Link to="/" />}>
            Retour à la galerie
          </ActionButton>
        }
      >
        Cet artefact n'existe pas, ou vous n'y avez pas accès.
      </EmptyState>
    );
  }
  if (!artifact) {
    return error ? (
      <div className="page">
        <InformationBanner status="negative" role="alert">
          {error}
        </InformationBanner>
      </div>
    ) : (
      <PageLoading />
    );
  }

  const shown = version ? Number(version) : artifact.currentVersion;
  const shownVersion = versions.find((v) => v.number === shown);
  const isOldVersion = shown !== artifact.currentVersion;
  const renderUrl = api.renderUrl(artifact.id, shown);
  const { compat } = artifact;
  const compatIssues = compat.dependsOnHostApi || compat.dependsOnConnector || compat.warnings.length > 0;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(artifact!.shareUrl || window.location.href);
      toast.show("Lien copié dans le presse-papiers", { status: "positive" });
    } catch {
      toast.show("Impossible de copier le lien", { status: "negative" });
    }
  }

  async function run(action: () => Promise<unknown>, done?: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
      if (done) toast.show(done, { status: "positive" });
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page page--wide viewer">
      <Breadcrumb aria-label="Fil d'Ariane">
        <BreadcrumbItem home aria-label="Galerie" render={<Link to="/" />} />
        {artifact.category && (
          <BreadcrumbItem render={<Link to={`/?category=${artifact.category.slug}`} />}>
            {artifact.category.name}
          </BreadcrumbItem>
        )}
        <BreadcrumbItem>{artifact.title}</BreadcrumbItem>
      </Breadcrumb>

      <header className="viewer__head">
        <div className="viewer__title">
          <div className="viewer__kicker">
            <Badge status="info">{TYPE_LABELS[artifact.type]}</Badge>
            {artifact.status !== "published" && (
              <Badge status={STATUS[artifact.status].badge}>{STATUS[artifact.status].label}</Badge>
            )}
          </div>
          <h1>{artifact.title}</h1>
          {artifact.description && <p className="viewer__description">{artifact.description}</p>}
          <p className="viewer__meta">
            Par <strong>{personName(artifact.author)}</strong> · version {artifact.currentVersion}, mise à jour{" "}
            {relativeDate(artifact.updatedAt)} · créé le {formatDate(artifact.createdAt)}
          </p>
          {artifact.tags.length > 0 && (
            <ul className="tag-row" aria-label="Tags">
              {artifact.tags.map((t) => (
                <li key={t.slug}>
                  <Tag outlined render={<Link to={`/?tags=${t.slug}`} />}>
                    # {t.name}
                  </Tag>
                </li>
              ))}
            </ul>
          )}
          {isAdmin ? (
            <Dropdown
              label="Visible par"
              className="visibility-select"
              options={[
                { value: EVERYONE, label: "Interne (Auteurs et admins)" },
                ...teams.map((t) => ({ value: t.slug, label: `Team ${t.name}` })),
              ]}
              value={artifact.team?.slug ?? EVERYONE}
              disabled={busy}
              onValueChange={(v) => {
                const team = !v || v === EVERYONE ? null : v;
                if (team === (artifact.team?.slug ?? null)) return;
                void run(
                  () => api.update(artifact.id, { team }),
                  team
                    ? `Artefact réservé à la team ${teams.find((t) => t.slug === team)?.name ?? team}`
                    : "Artefact interne : visible par les Auteurs et les admins",
                );
              }}
            />
          ) : (
            <p className="viewer__visibility">
              <LockIcon />{" "}
              {artifact.team ? (
                <>
                  Visible par la team <strong>{artifact.team.name}</strong>
                </>
              ) : (
                "Interne : visible par les Auteurs et les admins"
              )}
            </p>
          )}
        </div>

        <div className="viewer__actions">
          {artifact.canEdit && (
            <ActionButton iconLeft={<EditIcon />} render={<Link to={`/a/${artifact.id}/edit`} />}>
              Modifier
            </ActionButton>
          )}
          <ActionButton variant="secondary" iconLeft={<LinkIcon />} onClick={() => void copyLink()}>
            Copier le lien
          </ActionButton>
          <ActionButton variant="secondary" iconLeft={<HistoryIcon />} onClick={() => setHistoryOpen(true)}>
            {`Versions (${versions.length})`}
          </ActionButton>
          {artifact.canEdit && (
            <DropdownMenu
              trigger={<IconButton icon={<MoreIcon />} aria-label="Gérer l'artefact" disabled={busy} />}
              header="Statut de l'artefact"
            >
              {artifact.status !== "published" && (
                <DropdownMenuItem
                  icon={<EyeIcon />}
                  onClick={() => void run(() => api.setStatus(artifact.id, "published"), "Artefact publié")}
                >
                  Publier dans la galerie
                </DropdownMenuItem>
              )}
              {artifact.status === "published" && (
                <DropdownMenuItem
                  icon={<DraftIcon />}
                  onClick={() => void run(() => api.setStatus(artifact.id, "draft"), "Artefact repassé en brouillon")}
                >
                  Repasser en brouillon
                </DropdownMenuItem>
              )}
              {artifact.status !== "archived" && (
                <DropdownMenuItem icon={<ArchiveIcon />} tone="brand" onClick={() => setConfirmArchive(true)}>
                  Archiver
                </DropdownMenuItem>
              )}
            </DropdownMenu>
          )}
        </div>
      </header>

      {error && (
        <InformationBanner status="negative" role="alert">
          {error}
        </InformationBanner>
      )}

      {compatIssues && (
        <InformationBanner status="alert" title="Cet artefact peut ne pas fonctionner entièrement ici">
          <ul className="plain-list">
            {compat.dependsOnHostApi && (
              <li>Il utilise des fonctions de l'assistant qui l'a produit, indisponibles ici.</li>
            )}
            {compat.dependsOnConnector && (
              <li>Il appelle un connecteur de l'assistant ou une API de modèle, indisponible ici.</li>
            )}
            {compat.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </InformationBanner>
      )}

      {isOldVersion && (
        <InformationBanner
          status="info"
          title={`Version ${shown}${shownVersion ? ` du ${formatDate(shownVersion.createdAt)}` : ""}`}
          actions={
            <>
              <ActionButton variant="tertiary" render={<Link to={`/a/${artifact.id}`} />}>
                Voir la version actuelle
              </ActionButton>
              {artifact.canEdit && (
                <ActionButton
                  variant="tertiary"
                  loading={busy}
                  onClick={() =>
                    void run(async () => {
                      await api.restore(artifact.id, shown);
                      navigate(`/a/${artifact.id}`);
                    }, `Version ${shown} restaurée`)
                  }
                >
                  Restaurer cette version
                </ActionButton>
              )}
            </>
          }
        >
          Vous regardez une ancienne version. La version actuelle est la {artifact.currentVersion}.
        </InformationBanner>
      )}

      <section className="stage" aria-label="Aperçu de l'artefact">
        <div className="stage__bar">
          <span className="stage__dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span className="stage__label">
            {artifact.title} · v{shown}
          </span>
          <span className="stage__tools">
            <IconButton
              icon={<ExpandIcon />}
              aria-label="Plein écran"
              onClick={() => void frameWrapper.current?.requestFullscreen()}
            />
            <IconButton
              icon={<ExternalIcon />}
              aria-label="Ouvrir seul dans un nouvel onglet"
              render={
                <a href={isOldVersion ? renderUrl : artifact.shareUrl || renderUrl} target="_blank" rel="noopener" />
              }
            />
          </span>
        </div>
        <div className="stage__frame" ref={frameWrapper}>
          {/* Sans allow-same-origin : l'artefact s'exécute dans une origine opaque, sans accès à la session. */}
          <iframe
            key={renderUrl}
            title={artifact.title}
            src={renderUrl}
            sandbox="allow-scripts allow-popups allow-forms allow-modals"
            referrerPolicy="no-referrer"
            loading="eager"
          />
        </div>
      </section>

      <SidePanel open={historyOpen} onOpenChange={setHistoryOpen} title="Historique des versions">
        <ol className="versions">
          {versions.map((v) => (
            <li key={v.number} className="versions__item" aria-current={v.number === shown ? "true" : undefined}>
              <span className="versions__head">
                <Link
                  className="versions__link"
                  to={v.isCurrent ? `/a/${artifact.id}` : `/a/${artifact.id}/v/${v.number}`}
                  onClick={() => setHistoryOpen(false)}
                >
                  Version {v.number}
                </Link>
                {v.isCurrent && <Badge status="positive">Actuelle</Badge>}
              </span>
              <span className="versions__meta">
                {formatDate(v.createdAt)} · {personName(v.author)}
                {ORIGIN_LABELS[v.origin] ? ` · ${ORIGIN_LABELS[v.origin]}` : ""}
              </span>
              {v.note && <span className="versions__note">{v.note}</span>}
            </li>
          ))}
        </ol>
      </SidePanel>

      <MessageModal
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        status="warning"
        title="Archiver cet artefact ?"
        description="Il disparaîtra de la galerie."
        loading={busy}
        actions={
          <>
            <ActionButton
              variant="negative"
              onClick={() =>
                void run(() => api.setStatus(artifact.id, "archived"), "Artefact archivé").then(() =>
                  setConfirmArchive(false),
                )
              }
            >
              Archiver
            </ActionButton>
            <ActionButton variant="secondary" onClick={() => setConfirmArchive(false)}>
              Annuler
            </ActionButton>
          </>
        }
      />
    </div>
  );
}
