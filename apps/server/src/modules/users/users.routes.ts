import { updateRoleSchema } from "@sharetifact/shared";
import { Router } from "express";
import { requireAuth, requireRole } from "../../http/middlewares/auth.js";
import type { UsersService } from "./users.service.js";

export function usersRoutes(users: UsersService): Router {
  const router = Router();

  router.get("/me", requireAuth, async (req, res) => {
    res.json({ user: await users.toDto(req.user!) });
  });

  router.get("/admin/users", requireRole("admin"), async (_req, res) => {
    res.json({ users: await users.list() });
  });

  router.patch("/admin/users/:id/role", requireRole("admin"), async (req, res) => {
    const { role } = updateRoleSchema.parse(req.body);
    const updated = await users.changeRole(req.user!, String(req.params.id), role);
    res.json({ user: updated });
  });

  router.delete("/admin/users/:id/mcp-connections", requireRole("admin"), async (req, res) => {
    res.json({ revoked: await users.revokeMcpConnections(req.user!, String(req.params.id)) });
  });

  return router;
}
