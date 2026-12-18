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
    /** Serveur SMTP d'envoi des liens : smtp://utilisateur:mot-de-passe@hôte:587 ou smtps://…:465. */
    SMTP_URL: z
      .string()
      .optional()
      .transform((v) => v || undefined),
    MAIL_FROM_EMAIL: z.string().email().default("no-reply@example.org"),
    MAIL_FROM_NAME: z.string().default("Sharetifact"),
    ADMIN_EMAILS: csv,
    WEB_DIST_DIR: z.string().optional(),
    /**
     * Stockage des contenus, au choix : bucket compatible S3 (S3_BUCKET), bucket Google Cloud Storage
     * (GCS_BUCKET), sinon le disque (STORAGE_DIR, à placer sur un volume persistant en production).
     */
    S3_BUCKET: z
      .string()
      .optional()
      .transform((v) => v || undefined),
    /** Point d'accès d'un service compatible S3 autre qu'AWS (R2, Scaleway, OVH, MinIO…). */
    S3_ENDPOINT: z
      .string()
      .optional()
      .transform((v) => v || undefined),
    S3_REGION: z.string().default("us-east-1"),
    S3_FORCE_PATH_STYLE: z
      .enum(["true", "false", ""])
      .default("")
      .transform((v) => v === "true"),
    GCS_BUCKET: z
      .string()
      .optional()
      .transform((v) => v || undefined),
    /** Domaine d'univers Google Cloud (clouds souverains ou dédiés), si les bibliothèques ne le détectent pas seules. */
    GCS_UNIVERSE_DOMAIN: z
      .string()
      .optional()
      .transform((v) => v || undefined),
    STORAGE_DIR: z.string().default(".data/content"),
    /** Redirections OAuth acceptées en plus de celles des assistants courants (DEFAULT_REDIRECT_URIS) et des boucles locales. */
    OAUTH_EXTRA_REDIRECT_URIS: csv,
    /** Mode MCP stdio (local) : compte au nom duquel les outils publient. */
    MCP_STDIO_USER_EMAIL: z
      .string()
      .optional()
      .transform((v) => v?.trim().toLowerCase() || undefined)
      .pipe(z.string().email().optional()),
  })
  .refine((e) => e.NODE_ENV !== "production" || !/change-me/i.test(e.AUTH_SECRET), {
    message: "AUTH_SECRET est encore la valeur d'exemple : générez-en une avec openssl rand -base64 48",
    path: ["AUTH_SECRET"],
  })
  .refine((e) => e.NODE_ENV !== "production" || e.SMTP_URL, {
    message: "SMTP_URL est obligatoire en production",
    path: ["SMTP_URL"],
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
