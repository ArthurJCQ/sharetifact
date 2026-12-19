import { z } from "zod";

/** Une team, telle qu'affichée sur un artefact ou un utilisateur. */
export interface TeamRefDto {
  slug: string;
  name: string;
}

export interface TeamDto extends TeamRefDto {
  id: string;
  memberCount: number;
  artifactCount: number;
}

export const createTeamSchema = z.object({ name: z.string().trim().min(1, "Le nom est vide").max(60) });
export type CreateTeamInput = z.infer<typeof createTeamSchema>;

/** Remplace la liste complète des teams d'un utilisateur (identifiants de team). */
export const setUserTeamsSchema = z.object({ teams: z.array(z.string().uuid()).max(50) });
export type SetUserTeamsInput = z.infer<typeof setUserTeamsSchema>;

/**
 * Team d'un artefact à la publication ou à la mise à jour : slug ou nom d'une team existante.
 * null (ou absent à la publication) : interne, visible par les Auteurs et les admins.
 */
export const artifactTeamSchema = z.string().trim().max(60).nullish();
