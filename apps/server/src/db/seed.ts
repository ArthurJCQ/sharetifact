import { allowedDomains, categories } from "./schema.js";
import type { Database } from "./client.js";

/**
 * Données de référence, idempotentes.
 * Allowed email domains: ALLOWED_EMAIL_DOMAINS (comma-separated, subdomains included) seeds the list
 * only while it is empty, i.e. on first start. Admins then manage domains from the admin pages.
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
  const hasDomains = (await db.select({ domain: allowedDomains.domain }).from(allowedDomains).limit(1)).length > 0;
  if (domains.length > 0 && !hasDomains) {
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
