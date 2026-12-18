import type { ArtifactType } from "@sharetifact/shared";

export const TYPE_LABELS: Record<ArtifactType, string> = {
  html: "HTML",
  react: "React",
  markdown: "Markdown",
  svg: "SVG",
  mermaid: "Mermaid",
};

const DAY = 86_400_000;

export function isRecent(iso: string, days = 7): boolean {
  return Date.now() - new Date(iso).getTime() < days * DAY;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

export function relativeDate(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / DAY);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return "hier";
  if (days < 30) return `il y a ${days} jours`;
  return formatDate(iso);
}

export function personName(p: { email: string; name: string | null }): string {
  if (p.name) return p.name;
  const local = p.email.split("@")[0] ?? p.email;
  return local
    .split(/[._-]/)
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(" ");
}

/** Teinte stable par catégorie, pour les vignettes. */
export function hueFor(key: string): number {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}
