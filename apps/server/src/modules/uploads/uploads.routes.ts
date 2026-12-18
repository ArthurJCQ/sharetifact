import { MAX_ARTIFACT_BYTES } from "@sharetifact/shared";
import express, { Router } from "express";
import { AppError } from "../../shared/errors.js";
import type { UploadsService } from "./uploads.service.js";

/**
 * Cible des URL d'envoi signées (outil MCP create_upload_url), montée sous /api.
 * Authentifiée par le jeton de l'URL, sans cookie : `curl -T page.html "<url>"`.
 */
export function uploadsRoutes(uploads: UploadsService): Router {
  const router = Router();
  // Corps brut quel que soit le Content-Type annoncé (curl -T n'en met pas, --data-binary met du form).
  const raw = express.text({ type: () => true, limit: MAX_ARTIFACT_BYTES + 1024 });

  router.put("/uploads/:id", raw, async (req, res) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    if (typeof req.body !== "string") {
      throw new AppError(415, "unsupported_media_type", "Envoyez le fichier brut, par exemple avec curl -T page.html");
    }
    const expected = req.get("x-content-sha256") ?? undefined;
    const summary = await uploads.putViaUrl(String(req.params.id), token, req.body, expected);
    res.json({ upload: summary });
  });

  return router;
}
