import { z } from "zod";

export const ROLES = ["viewer", "publisher", "admin"] as const;
export type Role = (typeof ROLES)[number];

// Statuts, types et DTO des artefacts : voir artifacts.ts.
export * from "./artifacts.js";
// Galerie : filtres, cartes, compteurs.
export * from "./gallery.js";

/** Chemin relatif interne uniquement (pas de redirection ouverte). */
export const safeRedirectPath = z
  .string()
  .max(512)
  .regex(/^\/(?!\/)[^\s\\]*$/, "Chemin de redirection invalide");

export const magicLinkRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  redirectTo: safeRedirectPath.optional(),
});
export type MagicLinkRequest = z.infer<typeof magicLinkRequestSchema>;

export const updateRoleSchema = z.object({ role: z.enum(ROLES) });

export interface UserDto {
  id: string;
  email: string;
  name: string | null;
  role: Role;
}

export interface CategoryDto {
  id: string;
  slug: string;
  name: string;
  position: number;
}

export interface ApiError {
  error: { code: string; message: string; details?: string[] };
}
