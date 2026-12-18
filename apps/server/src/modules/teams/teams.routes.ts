import { createTeamSchema, setUserTeamsSchema } from "@sharetifact/shared";
import { Router } from "express";
import { requireAuth, requireRole } from "../../http/middlewares/auth.js";
import type { TeamsService } from "./teams.service.js";

export function teamsRoutes(teams: TeamsService): Router {
  const router = Router();

  // Liste lue par les sélecteurs de visibilité (publication, page de l'artefact).
  router.get("/teams", requireAuth, async (_req, res) => {
    res.json({ teams: await teams.list() });
  });

  router.post("/admin/teams", requireRole("admin"), async (req, res) => {
    const { name } = createTeamSchema.parse(req.body);
    const team = await teams.create(req.user!, name);
    res.status(201).json({ team });
  });

  router.delete("/admin/teams/:id", requireRole("admin"), async (req, res) => {
    await teams.delete(req.user!, String(req.params.id));
    res.status(204).end();
  });

  router.put("/admin/users/:id/teams", requireRole("admin"), async (req, res) => {
    const { teams: teamIds } = setUserTeamsSchema.parse(req.body);
    res.json({ teams: await teams.setUserTeams(req.user!, String(req.params.id), teamIds) });
  });

  return router;
}
