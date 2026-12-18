import { galleryQuerySchema } from "@sharetifact/shared";
import { Router } from "express";
import { requireAuth } from "../../http/middlewares/auth.js";
import type { GalleryService } from "./gallery.service.js";

export function galleryRoutes(gallery: GalleryService): Router {
  const router = Router();

  // GET /api/artifacts : la liste filtrée. Le détail (/api/artifacts/:id) est dans le module artifacts.
  router.get("/artifacts", requireAuth, async (req, res) => {
    const query = galleryQuerySchema.parse(req.query);
    res.json(await gallery.list(req.user!, query));
  });

  router.get("/gallery/facets", requireAuth, async (req, res) => {
    res.json(await gallery.facets(req.user!));
  });

  return router;
}
