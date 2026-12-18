import { createAllowedDomainSchema, emailDomainSchema, updateAllowedDomainSchema } from "@sharetifact/shared";
import { Router } from "express";
import { requireRole } from "../../http/middlewares/auth.js";
import type { DomainsService } from "./domains.service.js";

export function domainsRoutes(domains: DomainsService): Router {
  const router = Router();

  router.get("/admin/domains", requireRole("admin"), async (_req, res) => {
    res.json({ domains: await domains.list() });
  });

  router.post("/admin/domains", requireRole("admin"), async (req, res) => {
    const input = createAllowedDomainSchema.parse(req.body);
    res.status(201).json(await domains.create(req.user!, input));
  });

  router.patch("/admin/domains/:domain", requireRole("admin"), async (req, res) => {
    const domain = emailDomainSchema.parse(req.params.domain);
    const { teamId } = updateAllowedDomainSchema.parse(req.body);
    res.json(await domains.setTeam(req.user!, domain, teamId));
  });

  router.delete("/admin/domains/:domain", requireRole("admin"), async (req, res) => {
    await domains.delete(req.user!, emailDomainSchema.parse(req.params.domain));
    res.status(204).end();
  });

  return router;
}
