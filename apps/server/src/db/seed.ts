import { emailDomainSchema } from "@sharetifact/shared";
import { eq } from "drizzle-orm";
import { allowedDomains, categories, seedMarkers } from "./schema.js";
import type { Database } from "./client.js";

/**
 * Données de référence, idempotentes.
 * Allowed email domains: ALLOWED_EMAIL_DOMAINS (comma-separated, subdomains included) fills the list once,
 * on the first start where it is empty. Admins then manage domains from the admin pages: emptying the
 * list later is not undone at the next start.
 */
export function allowedDomainsFromEnv(value = process.env.ALLOWED_EMAIL_DOMAINS ?? ""): string[] {
  return value
    .split(",")
    .filter((d) => d.trim())
    .flatMap((d) => {
      const parsed = emailDomainSchema.safeParse(d);
      if (parsed.success) return [parsed.data];
      console.warn(`ALLOWED_EMAIL_DOMAINS : domaine invalide ignoré : « ${d.trim()} »`);
      return [];
    });
}

const ALLOWED_DOMAINS_SEED = "allowed_domains";

export const DEFAULT_CATEGORIES = [
  { slug: "produit", name: "Produit" },
  { slug: "tech", name: "Tech" },
  { slug: "analyses", name: "Analyses" },
  { slug: "prototypes", name: "Prototypes" },
  { slug: "presentation", name: "Présentation" },
];

export async function seedReferenceData(db: Database, domains: string[] = allowedDomainsFromEnv()): Promise<void> {
  await seedAllowedDomains(db, domains);
  await db
    .insert(categories)
    .values(DEFAULT_CATEGORIES.map((c, i) => ({ ...c, position: i })))
    .onConflictDoNothing({ target: categories.slug });
}

async function seedAllowedDomains(db: Database, domains: string[]): Promise<void> {
  await db.transaction(async (tx) => {
    const marker = await tx.select().from(seedMarkers).where(eq(seedMarkers.name, ALLOWED_DOMAINS_SEED)).limit(1);
    if (marker.length > 0) return;
    let hasDomains = (await tx.select({ domain: allowedDomains.domain }).from(allowedDomains).limit(1)).length > 0;
    if (!hasDomains && domains.length > 0) {
      await tx
        .insert(allowedDomains)
        .values(domains.map((domain) => ({ domain })))
        .onConflictDoNothing();
      hasDomains = true;
    }
    // Marked once the list has been filled (by the env or by an admin): an empty env leaves it open for later.
    if (hasDomains) await tx.insert(seedMarkers).values({ name: ALLOWED_DOMAINS_SEED }).onConflictDoNothing();
  });
}
