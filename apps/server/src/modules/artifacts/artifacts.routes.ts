import { publishArtifactSchema, setArtifactStatusSchema, updateArtifactSchema } from "@sharetifact/shared";
import { type Request, type RequestHandler, type Response, Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../http/middlewares/auth.js";
import { AppError } from "../../shared/errors.js";
import type { ArtifactsService } from "./artifacts.service.js";
import { RENDER_CSP } from "./build/render-policy.js";

const versionNumber = z.coerce.number().int().positive();
const restoreSchema = z.object({ note: z.string().trim().max(500).optional() });

/** Routes REST de publication et de versions, montées sous /api. */
export function artifactsRoutes(artifacts: ArtifactsService): Router {
  const router = Router();
  // L'adresse du rendu, ouverte dans un onglet, finit par être copiée et partagée : un visiteur sans session
  // passe par la connexion et revient sur l'artefact au lieu de recevoir une erreur JSON.
  router.get(["/artifacts/:id/render", "/artifacts/:id/versions/:n/render"], (req, res, next) => {
    if (req.user || !isPageNavigation(req)) return next();
    const id = encodeURIComponent(String(req.params.id));
    const back =
      req.params.n === undefined
        ? `/r/${id}`
        : `/api/artifacts/${id}/versions/${versionNumber.parse(req.params.n)}/render`;
    res.redirect(303, `/login?next=${encodeURIComponent(back)}`);
  });
  router.use("/artifacts", requireAuth);

  router.post("/artifacts", async (req, res) => {
    const input = publishArtifactSchema.parse(req.body);
    const result = await artifacts.publish(req.user!, input, "upload");
    res.status(201).json({ artifact: artifacts.toDetailDto(result.artifact, req.user!), versionCreated: true });
  });

  router.get("/artifacts/:id", async (req, res) => {
    const artifact = await artifacts.get(req.user!, req.params.id!);
    res.json({ artifact: artifacts.toDetailDto(artifact, req.user!) });
  });

  router.patch("/artifacts/:id", async (req, res) => {
    const input = updateArtifactSchema.parse(req.body);
    const result = await artifacts.update(req.user!, req.params.id!, input, "upload");
    res.json({ artifact: artifacts.toDetailDto(result.artifact, req.user!), versionCreated: result.versionCreated });
  });

  router.post("/artifacts/:id/status", async (req, res) => {
    const { status } = setArtifactStatusSchema.parse(req.body);
    const artifact = await artifacts.setStatus(req.user!, req.params.id!, status);
    res.json({ artifact: artifacts.toDetailDto(artifact, req.user!) });
  });

  router.get("/artifacts/:id/versions", async (req, res) => {
    const artifact = await artifacts.get(req.user!, req.params.id!);
    const versions = await artifacts.listVersions(req.user!, artifact.id);
    res.json({ versions: versions.map((v) => artifacts.toVersionDto(v, artifact)) });
  });

  router.get("/artifacts/:id/versions/:n/source", async (req, res) => {
    const { artifact, version, source } = await artifacts.getSource(
      req.user!,
      req.params.id!,
      versionNumber.parse(req.params.n),
    );
    res.json({ version: artifacts.toVersionDto(version, artifact), source });
  });

  router.post("/artifacts/:id/versions/:n/restore", async (req, res) => {
    const { note } = restoreSchema.parse(req.body ?? {});
    const result = await artifacts.restore(req.user!, req.params.id!, versionNumber.parse(req.params.n), note);
    res.json({ artifact: artifacts.toDetailDto(result.artifact, req.user!), versionCreated: result.versionCreated });
  });

  /**
   * HTML rendu d'une version, à charger dans une iframe sandbox. L'en-tête CSP sandbox donne au document
   * une origine opaque, même servi depuis l'origine de l'app. Une version ne change jamais : cache long.
   */
  const render: RequestHandler = async (req, res) => {
    const id = String(req.params.id);
    const n = req.params.n === undefined ? undefined : versionNumber.parse(req.params.n);
    sendRendered(res, (await artifacts.getRendered(req.user!, id, n)).html, n);
  };
  router.get("/artifacts/:id/render", render);
  router.get("/artifacts/:id/versions/:n/render", render);

  return router;
}

/**
 * Lien de partage pleine page, monté sous /r : la dernière version de l'artefact, sans l'interface autour.
 * Sans session, renvoie vers la connexion, puis le lien magique ramène ici.
 */
export function artifactsShareRoutes(artifacts: ArtifactsService): Router {
  const router = Router();
  router.get("/:id", async (req, res) => {
    const id = String(req.params.id);
    if (!req.user) {
      res.redirect(303, `/login?next=${encodeURIComponent(`/r/${id}`)}`);
      return;
    }
    try {
      sendRendered(res, (await artifacts.getRendered(req.user, id)).html);
    } catch (err) {
      // Artefact introuvable ou non visible : la page lecteur affiche le message adapté.
      if (err instanceof AppError && err.status === 404) {
        res.redirect(303, `/a/${encodeURIComponent(id)}`);
        return;
      }
      throw err;
    }
  });
  return router;
}

/**
 * Vrai pour une navigation de premier niveau (adresse saisie ou collée, nouvel onglet), faux pour l'iframe
 * de la page lecteur et les appels fetch. Sans en-tête Sec-Fetch-Dest (vieux navigateurs), on se fie à Accept.
 */
function isPageNavigation(req: Request): boolean {
  const dest = req.get("sec-fetch-dest");
  if (dest) return dest === "document";
  return req.accepts(["json", "html"]) === "html";
}

function sendRendered(res: Response, html: string, version?: number) {
  res.setHeader("content-security-policy", RENDER_CSP);
  res.setHeader("cross-origin-resource-policy", "same-origin");
  res.setHeader("cache-control", version === undefined ? "private, no-cache" : "private, max-age=31536000, immutable");
  res.type("html").send(html);
}
