import { z } from "zod";
import type { TeamRefDto } from "./teams.js";

/** An email domain allowed to sign in (subdomains included), optionally linked to a team. */
export interface AllowedDomainDto {
  domain: string;
  /** Team that new users of this domain join automatically; null: none. */
  team: (TeamRefDto & { id: string }) | null;
  /** Existing users whose email belongs to this domain. */
  userCount: number;
}

/** A domain name as typed by an admin: "@Example.com" becomes "example.com". */
export const emailDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((d) => d.replace(/^@/, ""))
  .pipe(
    z
      .string()
      .max(253)
      .regex(
        /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
        "Domaine invalide (ex. : example.com)",
      ),
  );

export const createAllowedDomainSchema = z.object({
  domain: emailDomainSchema,
  teamId: z.string().uuid().nullish(),
});
export type CreateAllowedDomainInput = z.infer<typeof createAllowedDomainSchema>;

export const updateAllowedDomainSchema = z.object({ teamId: z.string().uuid().nullable() });
export type UpdateAllowedDomainInput = z.infer<typeof updateAllowedDomainSchema>;
