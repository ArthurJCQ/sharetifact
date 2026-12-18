import { z } from "zod";

const csv = z
  .string()
  .default("")
  .transform((v) =>
    v
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(8080),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
    DATABASE_URL: z.string().url(),
    APP_BASE_URL: z
      .string()
      .url()
      .transform((u) => u.replace(/\/$/, "")),
    AUTH_SECRET: z.string().min(32),
    BREVO_API_KEY: z
      .string()
      .optional()
      .transform((v) => v || undefined),
    MAIL_FROM_EMAIL: z.string().email().default("no-reply@example.org"),
    MAIL_FROM_NAME: z.string().default("Sharetifact"),
    ADMIN_EMAILS: csv,
    WEB_DIST_DIR: z.string().optional(),
    /** Bucket Cloud Storage des contenus. Sans bucket, les contenus vont sur le disque (STORAGE_DIR). */
    STORAGE_BUCKET: z
      .string()
      .optional()
      .transform((v) => v || undefined),
    STORAGE_DIR: z.string().default(".data/content"),
    /** Domaine d'univers Google Cloud (clouds souverains ou dédiés), si les bibliothèques ne le détectent pas seules. */
    GCS_UNIVERSE_DOMAIN: z
      .string()
      .optional()
      .transform((v) => v || undefined),
    /** Redirections OAuth acceptées en plus de celles des assistants courants (DEFAULT_REDIRECT_URIS) et des boucles locales. */
    OAUTH_EXTRA_REDIRECT_URIS: csv,
    /** Mode MCP stdio (local) : compte au nom duquel les outils publient. */
    MCP_STDIO_USER_EMAIL: z
      .string()
      .optional()
      .transform((v) => v?.trim().toLowerCase() || undefined)
      .pipe(z.string().email().optional()),
  })
  .refine((e) => e.NODE_ENV !== "production" || e.BREVO_API_KEY, {
    message: "BREVO_API_KEY est obligatoire en production",
    path: ["BREVO_API_KEY"],
  })
  .refine((e) => e.NODE_ENV !== "production" || e.STORAGE_BUCKET, {
    message: "STORAGE_BUCKET est obligatoire en production",
    path: ["STORAGE_BUCKET"],
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Configuration invalide :\n${details}`);
  }
  return parsed.data;
}
