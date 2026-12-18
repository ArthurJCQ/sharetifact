import { allowedDomains, categories } from "./schema.js";
import type { Database } from "./client.js";

/**
 * Données de référence, idempotentes.
 * Domaines autorisés à se connecter : variable ALLOWED_EMAIL_DOMAINS (séparés par des virgules,
 * sous-domaines inclus), ajoutés à chaque migration. Rien n'est retiré automatiquement.
 */
export function allowedDomainsFromEnv(value = process.env.ALLOWED_EMAIL_DOMAINS ?? ""): string[] {
  return value
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
}

export const DEFAULT_CATEGORIES = [
  { slug: "produit", name: "Produit" },
  { slug: "tech", name: "Tech" },
  { slug: "analyses", name: "Analyses" },
  { slug: "prototypes", name: "Prototypes" },
  { slug: "presentation", name: "Présentation" },
];

export async function seedReferenceData(db: Database, domains: string[] = allowedDomainsFromEnv()): Promise<void> {
  if (domains.length > 0) {
    await db
      .insert(allowedDomains)
      .values(domains.map((domain) => ({ domain })))
      .onConflictDoNothing();
  }
  await db
    .insert(categories)
    .values(DEFAULT_CATEGORIES.map((c, i) => ({ ...c, position: i })))
    .onConflictDoNothing({ target: categories.slug });
}
