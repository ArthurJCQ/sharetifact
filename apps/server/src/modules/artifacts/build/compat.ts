import type { CompatReport } from "@sharetifact/shared";

/** CDN autorisés par la CSP de rendu (voir render-policy.ts). */
export const ALLOWED_CDN_HOSTS = [
  "cdnjs.cloudflare.com",
  "cdn.jsdelivr.net",
  "unpkg.com",
  "cdn.tailwindcss.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
] as const;

/** API injectées par l'interface de l'assistant qui a produit l'artefact. */
const HOST_API_PATTERNS: RegExp[] = [
  /\bwindow\.claude\b/,
  /\bclaude\.complete\s*\(/,
  /\bsendPrompt\s*\(/,
  /\bwindow\.storage\b/,
];

/** Appels à des connecteurs de l'assistant ou directement à une API de modèle. */
const CONNECTOR_PATTERNS: RegExp[] = [
  /\bcallMcpTool\b/,
  /\bwindow\.cowork\b/,
  /\bmcp_servers\b/,
  /api\.anthropic\.com/,
  /api\.openai\.com/,
  /generativelanguage\.googleapis\.com/,
  /api\.mistral\.ai/,
];

/** URLs réellement chargées par la page (scripts, styles, polices, imports, fetch). */
const RESOURCE_URL_PATTERNS: RegExp[] = [
  /<(?:script|img|iframe|source|video|audio)\b[^>]*\bsrc\s*=\s*["']?(https?:\/\/[^\s"'>]+)/gi,
  /<link\b[^>]*\bhref\s*=\s*["']?(https?:\/\/[^\s"'>]+)/gi,
  /\bfrom\s+["'](https?:\/\/[^"']+)["']/g,
  /\bimport\s*\(\s*["'](https?:\/\/[^"']+)["']/g,
  /\bfetch\s*\(\s*["'`](https?:\/\/[^"'`]+)/g,
  /@import\s+(?:url\(\s*)?["']?(https?:\/\/[^"')\s]+)/g,
  /\burl\(\s*["']?(https?:\/\/[^"')\s]+)/g,
];

/** Analyse statique de la source : ce qui ne marchera pas hors de l'assistant d'origine. */
export function analyzeCompat(source: string): CompatReport {
  const dependsOnHostApi = HOST_API_PATTERNS.some((p) => p.test(source));
  const dependsOnConnector = CONNECTOR_PATTERNS.some((p) => p.test(source));

  const hosts = new Set<string>();
  for (const pattern of RESOURCE_URL_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      try {
        const host = new URL(match[1]!).hostname.toLowerCase();
        if (!(ALLOWED_CDN_HOSTS as readonly string[]).includes(host)) hosts.add(host);
      } catch {
        // URL incomplète (gabarit, concaténation) : on l'ignore.
      }
    }
  }
  const externalHosts = [...hosts].sort();

  const warnings: string[] = [];
  if (dependsOnHostApi) {
    warnings.push(
      "L'artefact utilise des API fournies par l'assistant qui l'a produit (window.claude, sendPrompt ou window.storage) : ces fonctions ne marcheront pas dans Sharetifact.",
    );
  }
  if (dependsOnConnector) {
    warnings.push(
      "L'artefact appelle un connecteur de l'assistant ou une API de modèle : ces appels ne marcheront pas dans Sharetifact.",
    );
  }
  if (externalHosts.length > 0) {
    warnings.push(
      `Ressources externes bloquées à l'affichage : ${externalHosts.join(", ")}. CDN autorisés : ${ALLOWED_CDN_HOSTS.join(", ")}.`,
    );
  }
  return { dependsOnHostApi, dependsOnConnector, externalHosts, warnings };
}
