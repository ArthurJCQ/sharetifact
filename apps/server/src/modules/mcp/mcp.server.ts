import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  ARTIFACT_STATUSES,
  ARTIFACT_TYPES,
  MAX_ARTIFACT_BYTES,
  publishArtifactSchema,
  updateArtifactSchema,
} from "@sharetifact/shared";
import { z } from "zod";
import { AppError } from "../../shared/errors.js";
import type { Artifact } from "../artifacts/artifacts.js";
import type { ArtifactsService } from "../artifacts/artifacts.service.js";
import { MAX_CHUNK_BYTES, RECOMMENDED_CHUNK_BYTES, type UploadsService } from "../uploads/uploads.service.js";
import type { User } from "../users/user.js";

const INSTRUCTIONS = `Sharetifact est la galerie d'artefacts (pages, outils, schémas, documents générés par IA) de votre organisation.
Publiez un artefact avec publish_artifact (type html, react, markdown, svg ou mermaid), puis donnez l'URL renvoyée à l'utilisateur.
Pour modifier un artefact, préférez update_artifact avec edits[] (remplacements exacts) plutôt que de renvoyer tout le contenu.
Gros contenus (plus de ~40 Ko, ou plusieurs centaines de lignes) : ne les passez pas en un seul appel.
- Si vous avez un terminal : create_upload_url, puis envoyez le fichier tel quel avec curl -T, puis publish_artifact ou update_artifact avec upload_id. C'est le plus fiable : rien n'est recopié.
- Sinon : start_upload, puis append_chunk pour chaque morceau d'environ ${RECOMMENDED_CHUNK_BYTES / 1024} Ko (part = 1, 2, 3…, coupés n'importe où, recopiés à l'identique, sans rien ajouter entre les morceaux), puis finish_upload avec le nombre de morceaux, puis publish_artifact ou update_artifact avec upload_id.
Un envoi terminé reste utilisable une heure : si la compilation échoue, corrigez par update_artifact avec edits[] ou refaites un envoi.
Appelez list_taxonomy avant de choisir une catégorie ou des tags, pour réutiliser les noms existants.
Teams : si la demande de partage mentionne une team (ou une équipe), passez-la dans team (slug ou nom, voir list_taxonomy) ; l'artefact n'est alors visible que par les membres de cette team. Si aucune team n'est mentionnée, ne passez pas team : l'artefact reste interne, visible seulement par les Auteurs et les admins (jamais par les lecteurs, par exemple les clients) ; dites-le à l'utilisateur.
Lien de partage : après publish_artifact, update_artifact, restore_version et set_status, affichez TOUJOURS à l'utilisateur le lien shareUrl renvoyé, en entier et tel quel (lien cliquable, sans le raccourcir ni le reformuler), pour qu'il puisse le copier et l'envoyer à qui il veut. Ce lien reste le même d'une version à l'autre et montre toujours la dernière version, en pleine page ; il est ouvert à toute adresse email d'un domaine autorisé, après connexion par lien magique. N'inventez jamais un lien : utilisez celui de la réponse.
Rappel : pas de données confidentielles, l'auteur est responsable de ce qu'il partage.`;

const tagsShape = z.array(z.string()).max(20);

const teamShape = z
  .string()
  .nullable()
  .optional()
  .describe(
    "Team qui pourra voir l'artefact (slug ou nom, voir list_taxonomy). À ne passer que si la demande mentionne une team ; sans team, l'artefact est interne (Auteurs et admins seulement).",
  );

/** Résultat d'écriture : le lien de partage en tête, dans un bloc à part, puis le détail en JSON. */
function shared(
  headline: string,
  artifact: { shareUrl: string; status: string; team?: { name: string } | null },
  data: unknown,
): CallToolResult {
  const visibility =
    artifact.status === "published"
      ? artifact.team
        ? `Visible par les membres de la team « ${artifact.team.name} » (et les admins) connectés à Sharetifact.`
        : "Visible par toute personne autorisée connectée à Sharetifact."
      : artifact.status === "draft"
        ? "Brouillon : seul vous (et les admins) le voyez. Passez-le en published avec set_status pour le partager."
        : "Archivé : retiré de la galerie, visible seulement par vous et les admins.";
  return {
    content: [
      {
        type: "text",
        text: `${headline}\n\n🔗 Lien à partager : ${artifact.shareUrl}\n${visibility}\n\nAffichez ce lien à l'utilisateur tel quel pour qu'il puisse le copier.`,
      },
      { type: "text", text: JSON.stringify(data, null, 2) },
    ],
  };
}

function ok(data: unknown, text?: string): CallToolResult {
  const json = JSON.stringify(data, null, 2);
  return { content: [{ type: "text", text: text ? `${text}\n\n${json}` : json }] };
}

function fail(err: unknown): CallToolResult {
  if (err instanceof AppError) {
    const details = err.details?.length ? `\n- ${err.details.join("\n- ")}` : "";
    return { isError: true, content: [{ type: "text", text: `${err.message}${details}` }] };
  }
  if (err instanceof z.ZodError) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Paramètres invalides : ${err.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(", ")}`,
        },
      ],
    };
  }
  throw err;
}

/** Crée un serveur MCP pour un utilisateur authentifié (mode sans état : un serveur par requête). */
export function createMcpServer(artifacts: ArtifactsService, uploads: UploadsService, user: User): McpServer {
  const server = new McpServer({ name: "sharetifact", version: "1.0.0" }, { instructions: INSTRUCTIONS });

  const summary = (a: Artifact) => ({
    id: a.id,
    title: a.title,
    url: artifacts.url(a.id),
    shareUrl: artifacts.shareUrl(a.id),
    status: a.status,
    type: a.currentVersion.type,
    version: a.currentVersion.number,
    category: a.category?.slug ?? null,
    tags: a.tags.map((t) => t.slug),
    team: a.team ? { slug: a.team.slug, name: a.team.name } : null,
    author: a.author.email,
    updatedAt: a.updatedAt.toISOString(),
  });

  const writeResult = (a: Artifact, versionCreated: boolean) => ({
    ...summary(a),
    versionCreated,
    versionUrl: artifacts.url(a.id, a.currentVersion.number),
    compatibilityWarnings: a.compat.warnings,
  });

  /** content direct, ou contenu d'un envoi terminé (upload_id). */
  const withContent = async <T extends { content?: string; upload_id?: string }>(args: T) => {
    const { upload_id, ...rest } = args;
    if (upload_id === undefined) return rest;
    if (rest.content !== undefined)
      throw new AppError(400, "bad_request", "Donnez soit content, soit upload_id, pas les deux");
    return { ...rest, content: await uploads.resolveContent(user, upload_id) };
  };

  const run = async (fn: () => Promise<CallToolResult>) => {
    try {
      return await fn();
    } catch (err) {
      return fail(err);
    }
  };

  server.registerTool(
    "publish_artifact",
    {
      title: "Publier un artefact",
      description: `Publie un nouvel artefact dans Sharetifact et crée sa version 1. Renvoie son id et son lien de partage (shareUrl), à afficher tel quel à l'utilisateur.
- type "html" : page HTML complète ou fragment ; "react" : composant JSX avec export default (bibliothèques : react, recharts, lucide-react, lodash, d3, three, papaparse, mathjs, chart.js, date-fns, @/components/ui/*, Tailwind) ; "markdown", "svg", "mermaid" : source brute.
- Le contenu est compilé : en cas d'échec rien n'est publié et l'erreur précise est renvoyée, corrigez puis réessayez.
- Contenu : content, ou upload_id pour un gros contenu envoyé en morceaux (start_upload) ou par URL signée (create_upload_url). Au-delà de ~40 Ko, utilisez upload_id.
- Taille maximale : ${MAX_ARTIFACT_BYTES / 1024 / 1024} Mo.`,
      inputSchema: {
        title: z.string().describe("Titre affiché dans la galerie"),
        type: z.enum(ARTIFACT_TYPES),
        content: z.string().optional().describe("Source complète de l'artefact (sinon upload_id)"),
        upload_id: z
          .string()
          .optional()
          .describe("Envoi terminé (finish_upload ou URL signée) à utiliser comme contenu"),
        description: z.string().optional().describe("Une ou deux phrases pour la carte de la galerie"),
        category: z.string().optional().describe("Slug d'une catégorie existante (voir list_taxonomy)"),
        tags: tagsShape.optional(),
        team: teamShape,
        status: z.enum(["draft", "published"]).optional().describe("published par défaut"),
        note: z.string().optional().describe("Note de version"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const result = await artifacts.publish(user, publishArtifactSchema.parse(await withContent(args)), "mcp");
        const a = result.artifact;
        return shared(`✅ Artefact publié : « ${a.title} » (version 1)`, writeResult(a, true), writeResult(a, true));
      }),
  );

  server.registerTool(
    "update_artifact",
    {
      title: "Mettre à jour un artefact",
      description: `Crée une nouvelle version d'un artefact et/ou modifie ses métadonnées. Les versions précédentes restent consultables. Renvoie le lien de partage (shareUrl), inchangé d'une version à l'autre, à afficher tel quel à l'utilisateur.
- Préférez edits : liste de remplacements exacts { old, new } appliqués dans l'ordre à la version courante ; chaque "old" doit apparaître exactement une fois.
- Sinon content : la source complète, ou upload_id pour un gros contenu envoyé en morceaux. Un seul des trois.
- Sans content ni edits, seules les métadonnées changent. Un contenu identique ne crée pas de version.`,
      inputSchema: {
        id: z.string().describe("Identifiant de l'artefact (6 caractères)"),
        edits: z.array(z.object({ old: z.string(), new: z.string() })).optional(),
        content: z.string().optional(),
        upload_id: z.string().optional().describe("Envoi terminé à utiliser comme nouveau contenu complet"),
        type: z.enum(ARTIFACT_TYPES).optional().describe("Uniquement pour changer de type, avec un nouveau contenu"),
        title: z.string().optional(),
        description: z.string().optional(),
        category: z.string().optional(),
        tags: tagsShape.optional().describe("Remplace la liste complète des tags"),
        team: teamShape.describe(
          "Change la team qui peut voir l'artefact (slug ou nom) ; « interne » ou null pour le réserver aux Auteurs et admins. Absent : inchangée.",
        ),
        note: z.string().optional().describe("Note de version"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ id, ...rest }) =>
      run(async () => {
        const result = await artifacts.update(user, id, updateArtifactSchema.parse(await withContent(rest)), "mcp");
        const a = result.artifact;
        const headline = result.versionCreated
          ? `✅ Version ${a.currentVersion.number} publiée : « ${a.title} »`
          : `✅ « ${a.title} » : aucune nouvelle version (contenu inchangé), métadonnées à jour`;
        const data = writeResult(a, result.versionCreated);
        return shared(headline, data, data);
      }),
  );

  server.registerTool(
    "get_artifact",
    {
      title: "Lire un artefact",
      description:
        "Renvoie les métadonnées et la source d'un artefact (version courante ou version donnée), pour le reprendre ou le modifier.",
      inputSchema: {
        id: z.string(),
        version: z.number().int().positive().optional(),
        include_html: z.boolean().optional().describe("Ajoute le HTML compilé (volumineux pour React)"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ id, version, include_html }) =>
      run(async () => {
        const { artifact, version: v, source } = await artifacts.getSource(user, id, version);
        const html = include_html ? (await artifacts.getRendered(user, id, v.number)).html : undefined;
        return ok({
          ...summary(artifact),
          description: artifact.description,
          compatibilityWarnings: artifact.compat.warnings,
          shownVersion: { number: v.number, type: v.type, note: v.note, createdAt: v.createdAt.toISOString() },
          source,
          ...(html !== undefined ? { html } : {}),
        });
      }),
  );

  server.registerTool(
    "list_artifacts",
    {
      title: "Chercher des artefacts",
      description: "Recherche des artefacts par texte, catégorie, tags ou auteur, pour retrouver un id.",
      inputSchema: {
        query: z.string().optional().describe("Texte cherché dans le titre et la description"),
        category: z.string().optional(),
        tags: tagsShape.optional().describe("Tous ces tags"),
        mine: z.boolean().optional().describe("Uniquement mes artefacts (brouillons compris)"),
        include_archived: z.boolean().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const found = await artifacts.search(user, { ...args, includeArchived: args.include_archived });
        return ok({ count: found.length, artifacts: found.map(summary) });
      }),
  );

  server.registerTool(
    "list_versions",
    {
      title: "Historique des versions",
      description: "Liste les versions d'un artefact, de la plus récente à la plus ancienne.",
      inputSchema: { id: z.string() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ id }) =>
      run(async () => {
        const artifact = await artifacts.get(user, id);
        const versions = await artifacts.listVersions(user, id);
        return ok({
          id,
          currentVersion: artifact.currentVersion.number,
          versions: versions.map((v) => ({
            number: v.number,
            type: v.type,
            note: v.note,
            origin: v.origin,
            author: v.author.email,
            sizeBytes: v.sizeBytes,
            createdAt: v.createdAt.toISOString(),
            url: artifacts.url(id, v.number),
          })),
        });
      }),
  );

  server.registerTool(
    "restore_version",
    {
      title: "Restaurer une version",
      description: "Crée une nouvelle version avec le contenu d'une version précédente (l'historique est conservé).",
      inputSchema: { id: z.string(), version: z.number().int().positive(), note: z.string().optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ id, version, note }) =>
      run(async () => {
        const result = await artifacts.restore(user, id, version, note);
        const a = result.artifact;
        const data = writeResult(a, result.versionCreated);
        const headline = result.versionCreated
          ? `✅ Version ${version} restaurée : « ${a.title} » est maintenant en version ${a.currentVersion.number}`
          : `✅ « ${a.title} » : la version ${version} est déjà la version courante`;
        return shared(headline, data, data);
      }),
  );

  server.registerTool(
    "set_status",
    {
      title: "Changer le statut",
      description:
        "Passe un artefact en brouillon (visible par son auteur seulement), publié (visible par tous, ou par sa team s'il en a une) ou archivé (retiré de la galerie).",
      inputSchema: { id: z.string(), status: z.enum(ARTIFACT_STATUSES) },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ id, status }) =>
      run(async () => {
        const artifact = await artifacts.setStatus(user, id, status);
        const data = summary(artifact);
        return shared(`✅ « ${artifact.title} » est maintenant au statut ${artifact.status}`, data, data);
      }),
  );

  server.registerTool(
    "start_upload",
    {
      title: "Commencer un envoi en morceaux",
      description: `Ouvre un envoi pour un gros contenu (plus de ~40 Ko) qu'il serait risqué de passer en un seul appel. Renvoie upload_id.
Ensuite : append_chunk pour chaque morceau (~${RECOMMENDED_CHUNK_BYTES / 1024} Ko), finish_upload, puis publish_artifact ou update_artifact avec upload_id. L'envoi expire au bout d'une heure.`,
      inputSchema: {},
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    () => run(async () => ok(await uploads.start(user))),
  );

  server.registerTool(
    "append_chunk",
    {
      title: "Envoyer un morceau",
      description: `Ajoute le morceau suivant d'un envoi. Les morceaux sont collés bout à bout sans séparateur : coupez n'importe où (même au milieu d'une ligne) et recopiez chaque morceau à l'identique.
- part commence à 1 et augmente de 1. Renvoyer un morceau déjà reçu à l'identique est sans effet (reprise après erreur).
- Taille conseillée ~${RECOMMENDED_CHUNK_BYTES / 1024} Ko, maximum ${MAX_CHUNK_BYTES / 1024} Ko.
- La réponse donne la fin du morceau reçu (chunkTail, retours à la ligne notés ⏎) : vérifiez qu'elle correspond.`,
      inputSchema: {
        upload_id: z.string(),
        part: z.number().int().positive(),
        content: z.string(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ upload_id, part, content }) => run(async () => ok(await uploads.appendChunk(user, upload_id, part, content))),
  );

  server.registerTool(
    "finish_upload",
    {
      title: "Terminer un envoi",
      description: `Vérifie qu'il ne manque aucun morceau et scelle l'envoi. Renvoie la taille, l'empreinte SHA-256, le début et la fin du contenu reçu.
Donnez sha256 (empreinte du contenu complet) si vous pouvez la calculer, sinon le nombre de morceaux suffit. Ensuite, publish_artifact ou update_artifact avec upload_id.`,
      inputSchema: {
        upload_id: z.string(),
        expected_parts: z.number().int().positive().describe("Nombre de morceaux envoyés"),
        sha256: z.string().optional().describe("Empreinte SHA-256 hexadécimale du contenu complet, si connue"),
        size_bytes: z.number().int().positive().optional().describe("Taille en octets UTF-8, si connue"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ upload_id, expected_parts, sha256, size_bytes }) =>
      run(async () => {
        const summary = await uploads.finish(user, upload_id, { parts: expected_parts, sha256, sizeBytes: size_bytes });
        return ok(summary, "Envoi complet. Publiez-le avec publish_artifact ou update_artifact et upload_id.");
      }),
  );

  server.registerTool(
    "create_upload_url",
    {
      title: "Obtenir une URL d'envoi",
      description: `Pour les clients qui ont un terminal : renvoie une URL signée, valable 15 minutes et utilisable une fois, où envoyer le fichier tel quel, sans le recopier dans un appel d'outil :
  curl -fsS -T page.html "<url>"
(en option, -H "X-Content-SHA256: <empreinte>" pour faire vérifier l'empreinte). La réponse de curl donne la taille et l'empreinte reçues. Ensuite, publish_artifact ou update_artifact avec upload_id. Sans terminal, utilisez start_upload.`,
      inputSchema: {},
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    () =>
      run(async () => {
        const created = await uploads.createUploadUrl(user);
        return ok({ ...created, curl: `curl -fsS -T <fichier> "${created.url}"` });
      }),
  );

  server.registerTool(
    "list_taxonomy",
    {
      title: "Catégories et tags",
      description:
        "Liste les catégories, les tags et les teams existants, à réutiliser plutôt que d'en inventer. Une team restreint la visibilité d'un artefact à ses membres.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => run(async () => ok(await artifacts.taxonomy())),
  );

  return server;
}
