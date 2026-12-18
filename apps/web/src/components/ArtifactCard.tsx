import { Badge, Skeleton, Tag } from "../ui";
import type { ArtifactCardDto } from "@sharetifact/shared";
import { Link } from "react-router";
import { hueFor, isRecent, personName, relativeDate, TYPE_LABELS } from "../format";

export function ArtifactCard({ artifact }: { artifact: ArtifactCardDto }) {
  const hue = hueFor(artifact.category?.slug ?? "none");
  const isNew = isRecent(artifact.createdAt);
  const isUpdated = !isNew && (artifact.currentVersion ?? 1) > 1 && isRecent(artifact.updatedAt);
  const initials = artifact.title
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

  return (
    <article className="artifact-card">
      <div className="artifact-card__thumb" style={{ "--hue": hue } as React.CSSProperties} aria-hidden="true">
        <span className="artifact-card__initials">{initials}</span>
        {artifact.type && <span className="artifact-card__type">{TYPE_LABELS[artifact.type]}</span>}
      </div>
      <div className="artifact-card__body">
        {(artifact.status === "draft" || isNew || isUpdated || artifact.team) && (
          <div className="artifact-card__badges">
            {artifact.status === "draft" && <Badge status="warning">Brouillon</Badge>}
            {artifact.team && <Badge status="inactive">{`Team ${artifact.team.name}`}</Badge>}
            {isNew && <Badge status="positive">Nouveau</Badge>}
            {isUpdated && <Badge status="info">Mis à jour</Badge>}
          </div>
        )}
        <h3 className="artifact-card__title">
          {/* Le lien couvre toute la carte (::after) : un seul arrêt de tabulation par carte. */}
          <Link to={`/a/${artifact.id}`} className="artifact-card__link">
            {artifact.title}
          </Link>
        </h3>
        {artifact.description && <p className="artifact-card__description">{artifact.description}</p>}
        {artifact.tags.length > 0 && (
          <ul className="tag-row" aria-label="Tags">
            {artifact.tags.slice(0, 3).map((t) => (
              <li key={t.slug}>
                <Tag>{t.name}</Tag>
              </li>
            ))}
            {artifact.tags.length > 3 && (
              <li>
                <Tag aria-label={`${artifact.tags.length - 3} autres tags`}>+{artifact.tags.length - 3}</Tag>
              </li>
            )}
          </ul>
        )}
        <p className="artifact-card__meta">
          <span>{personName(artifact.author)}</span>
          <span aria-hidden="true">·</span>
          <span>{relativeDate(artifact.updatedAt)}</span>
          {artifact.category && (
            <>
              <span aria-hidden="true">·</span>
              <span>{artifact.category.name}</span>
            </>
          )}
        </p>
      </div>
    </article>
  );
}

export function ArtifactCardSkeleton() {
  return (
    <div className="artifact-card artifact-card--skeleton" aria-hidden="true">
      <Skeleton shape="rect" className="artifact-card__thumb" />
      <div className="artifact-card__body">
        <Skeleton style={{ width: "70%" }} />
        <Skeleton lines={2} />
        <Skeleton style={{ width: "40%" }} />
      </div>
    </div>
  );
}
