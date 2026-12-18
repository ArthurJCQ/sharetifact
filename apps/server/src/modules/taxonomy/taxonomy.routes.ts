import { Router } from "express";
import { requireAuth } from "../../http/middlewares/auth.js";
import type { CategoryRepository } from "./taxonomy.js";

export function taxonomyRoutes(categories: CategoryRepository): Router {
  const router = Router();
  router.get("/categories", requireAuth, async (_req, res) => {
    res.json({ categories: await categories.list() });
  });
  return router;
}
