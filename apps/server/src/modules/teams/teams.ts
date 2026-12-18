import type { TeamDto, TeamRefDto } from "@sharetifact/shared";
import { badRequest } from "../../shared/errors.js";
import { slugify } from "../artifacts/artifacts.js";

export interface Team {
  id: string;
  slug: string;
  name: string;
}

export interface TeamRepository {
  /** Toutes les teams, par nom, avec leurs nombres de membres et d'artefacts. */
  list(): Promise<TeamDto[]>;
  findById(id: string): Promise<Team | null>;
  findBySlug(slug: string): Promise<Team | null>;
  create(input: { slug: string; name: string }): Promise<Team>;
  delete(id: string): Promise<void>;
  /** Identifiants des teams dont l'utilisateur est membre. */
  teamIdsOf(userId: string): Promise<string[]>;
  /** Teams de chaque utilisateur demandé (absent : aucune team). */
  teamsOfUsers(userIds: string[]): Promise<Map<string, TeamRefDto[]>>;
  /** Remplace la liste complète des teams d'un utilisateur. */
  setUserTeams(userId: string, teamIds: string[]): Promise<void>;
  /** Adds users to a team, keeping existing members. Returns how many were not members yet. */
  addMembers(teamId: string, userIds: string[]): Promise<number>;
}

/**
 * Mots qui, à la place d'une team, veulent dire « sans team » : l'artefact est alors interne (Auteurs et admins).
 * Les anciens alias (« tout le monde »…) restent acceptés pour les assistants déjà configurés.
 */
export const EVERYONE_ALIASES = new Set(["interne", "internal", "tout-le-monde", "tous", "public", "everyone", "all"]);

/**
 * Team demandée pour un artefact : undefined ne change rien, null, vide ou « interne » le rend interne
 * (Auteurs et admins), sinon le slug ou le nom d'une team existante (erreur 400 listant les teams sinon).
 */
export function matchTeam(input: string | null | undefined, teams: Team[]): Team | null | undefined {
  if (input === undefined) return undefined;
  if (input === null || input.trim() === "") return null;
  const wanted = slugify(input);
  const found = teams.find((t) => t.slug === wanted || slugify(t.name) === wanted);
  if (found) return { id: found.id, slug: found.slug, name: found.name };
  if (EVERYONE_ALIASES.has(wanted)) return null;
  const known = teams.length ? `Teams : ${teams.map((t) => t.slug).join(", ")}.` : "Aucune team n'existe encore.";
  throw badRequest(`Team inconnue : « ${input} ». ${known} Sans team, l'artefact est interne (Auteurs et admins).`);
}
