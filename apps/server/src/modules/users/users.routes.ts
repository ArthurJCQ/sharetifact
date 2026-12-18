import { updateRoleSchema } from "@sharetifact/shared";
import { Router } from "express";
import { requireAuth, requireRole } from "../../http/middlewares/auth.js";
import { toUserDto } from "./user.js";
import type { UsersService } from "./users.service.js";

export function usersRoutes(users: UsersService): Router {
  const router = Router();

  router.get("/me", requireAuth, (req, res) => {
    res.json({ user: toUserDto(req.user!) });
  });

  router.get("/admin/users", requireRole("admin"), async (_req, res) => {
    res.json({ users: (await users.list()).map(toUserDto) });
  });

  router.patch("/admin/users/:id/role", requireRole("admin"), async (req, res) => {
    const { role } = updateRoleSchema.parse(req.body);
    const updated = await users.changeRole(req.user!, String(req.params.id), role);
    res.json({ user: toUserDto(updated) });
  });

  return router;
}
