import { createHash } from "node:crypto";
import { MAX_ARTIFACT_BYTES } from "@sharetifact/shared";
import type { Clock } from "../../shared/clock.js";
import { generateToken, type TokenHasher } from "../../shared/crypto.js";
import { forbidden, notFound, unprocessable } from "../../shared/errors.js";
import { canPublish } from "../artifacts/artifacts.service.js";
import type { User } from "../users/user.js";
import type { UploadRepository, UploadSession } from "./uploads.js";

/** Taille conseillée d'un morceau : assez petite pour qu'un appel d'outil reste fiable. */
export const RECOMMENDED_CHUNK_BYTES = 50 * 1024;
export const MAX_CHUNK_BYTES = 256 * 1024;
export const MAX_PARTS = 1000;
export const UPLOAD_TTL_MINUTES = 60;
/** Durée de validité d'une URL d'envoi signée. */
export const UPLOAD_URL_TTL_MINUTES = 15;

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const bytes = (s: string) => Buffer.byteLength(s, "utf8");
const uploadError = (message: string, details?: string[]) => unprocessable("upload_error", message, details);

/** Début et fin du contenu, pour que Claude vérifie qu'aucun morceau n'a été tronqué ou décalé. */
function preview(content: string) {
  const flat = (s: string) => s.replace(/\n/g, "⏎");
  return { head: flat(content.slice(0, 80)), tail: flat(content.slice(-80)) };
}

export interface UploadSummary {
  uploadId: string;
  parts: number;
  sizeBytes: number;
  sha256: string;
  head: string;
  tail: string;
}

/**
 * Envoi d'un gros contenu en plusieurs fois (PLAN 7.3), pour ne pas tout recopier dans un seul appel d'outil.
 * Deux voies, qui aboutissent au même envoi scellé, réutilisable par publish_artifact et update_artifact :
 * des morceaux successifs (start / append / finish), ou un PUT unique sur une URL signée (curl).
 */
export class UploadsService {
  constructor(
    private readonly deps: { uploads: UploadRepository; hasher: TokenHasher; clock: Clock },
    private readonly config: { appBaseUrl: string },
  ) {}

  async start(user: User) {
    this.assertCanPublish(user);
    const now = this.deps.clock.now();
    await this.deps.uploads.deleteExpired(now);
    const session = await this.deps.uploads.create({
      userId: user.id,
      urlTokenHash: null,
      expiresAt: new Date(now.getTime() + UPLOAD_TTL_MINUTES * 60_000),
    });
    return {
      uploadId: session.id,
      expiresAt: session.expiresAt.toISOString(),
      recommendedChunkBytes: RECOMMENDED_CHUNK_BYTES,
      maxChunkBytes: MAX_CHUNK_BYTES,
      maxTotalBytes: MAX_ARTIFACT_BYTES,
    };
  }

  /** Ajoute le morceau n° part (à partir de 1). Renvoyer un morceau déjà reçu, à l'identique, est sans effet. */
  async appendChunk(user: User, uploadId: string, part: number, content: string) {
    const session = await this.getOpen(user, uploadId);
    const size = bytes(content);
    if (size === 0) throw uploadError("Le morceau est vide.");
    if (size > MAX_CHUNK_BYTES) {
      throw uploadError(`Morceau trop gros (${size} octets, maximum ${MAX_CHUNK_BYTES}). Découpez-le davantage.`);
    }
    const hash = sha256(content);
    const stats = await this.deps.uploads.chunkStats(session.id);

    if (part <= stats.count) {
      const existing = await this.deps.uploads.findChunk(session.id, part);
      if (existing?.sha256 === hash) return this.chunkReceipt(part, hash, content, stats);
      throw uploadError(
        `Le morceau ${part} a déjà été reçu avec un contenu différent. Recommencez avec start_upload si vous voulez repartir de zéro.`,
      );
    }
    if (part !== stats.count + 1) {
      throw uploadError(`Morceau ${part} reçu alors que le suivant attendu est le ${stats.count + 1}.`);
    }
    if (part > MAX_PARTS) throw uploadError(`Pas plus de ${MAX_PARTS} morceaux par envoi.`);
    if (stats.sizeBytes + size > MAX_ARTIFACT_BYTES) {
      throw uploadError(`Le contenu dépasserait ${MAX_ARTIFACT_BYTES / 1024 / 1024} Mo.`);
    }
    if (!(await this.deps.uploads.addChunk(session.id, { part, content, sha256: hash, sizeBytes: size }))) {
      throw uploadError(`Le morceau ${part} a été reçu en double au même moment ; renvoyez-le.`);
    }
    return this.chunkReceipt(part, hash, content, { count: part, sizeBytes: stats.sizeBytes + size });
  }

  /** Vérifie le nombre de morceaux (et l'empreinte si elle est fournie), puis scelle l'envoi. */
  async finish(
    user: User,
    uploadId: string,
    expected: { parts: number; sha256?: string; sizeBytes?: number },
  ): Promise<UploadSummary> {
    const session = await this.getOwned(user, uploadId);
    const content = await this.assemble(session.id);
    const parts = (await this.deps.uploads.chunkStats(session.id)).count;
    const summary = this.summary(session.id, parts, content);
    if (session.status === "sealed") return summary;

    const problems: string[] = [];
    if (parts !== expected.parts) problems.push(`${parts} morceau(x) reçu(s), ${expected.parts} annoncé(s).`);
    if (expected.sha256 && expected.sha256.toLowerCase() !== summary.sha256) {
      problems.push(`Empreinte SHA-256 différente : reçu ${summary.sha256}, attendu ${expected.sha256.toLowerCase()}.`);
    }
    if (expected.sizeBytes !== undefined && expected.sizeBytes !== summary.sizeBytes) {
      problems.push(`Taille différente : reçu ${summary.sizeBytes} octets, attendu ${expected.sizeBytes}.`);
    }
    if (problems.length > 0) throw uploadError("L'envoi est incomplet ou altéré : rien n'a été scellé.", problems);

    await this.deps.uploads.seal(session.id, { sha256: summary.sha256, sizeBytes: summary.sizeBytes });
    return summary;
  }

  /** Crée un envoi qu'on remplit d'un seul PUT, par exemple avec curl depuis un terminal. */
  async createUploadUrl(user: User) {
    this.assertCanPublish(user);
    const now = this.deps.clock.now();
    await this.deps.uploads.deleteExpired(now);
    const token = generateToken();
    const session = await this.deps.uploads.create({
      userId: user.id,
      urlTokenHash: this.deps.hasher.hash(token),
      expiresAt: new Date(now.getTime() + UPLOAD_URL_TTL_MINUTES * 60_000),
    });
    const url = `${this.config.appBaseUrl}/api/uploads/${session.id}?token=${encodeURIComponent(token)}`;
    return { uploadId: session.id, url, expiresAt: session.expiresAt.toISOString(), maxTotalBytes: MAX_ARTIFACT_BYTES };
  }

  /** Reçoit le contenu complet sur l'URL signée et scelle l'envoi. */
  async putViaUrl(uploadId: string, token: string, content: string, expectedSha256?: string): Promise<UploadSummary> {
    const session = await this.deps.uploads.findByUrlToken(this.deps.hasher.hash(token));
    if (!session || session.id !== uploadId || session.expiresAt <= this.deps.clock.now()) {
      throw notFound("URL d'envoi invalide ou expirée");
    }
    if (session.status !== "open") throw uploadError("Cette URL d'envoi a déjà servi.");
    const size = bytes(content);
    if (size === 0) throw uploadError("Le contenu est vide.");
    if (size > MAX_ARTIFACT_BYTES) throw uploadError(`Le contenu dépasse ${MAX_ARTIFACT_BYTES / 1024 / 1024} Mo.`);
    const hash = sha256(content);
    if (expectedSha256 && expectedSha256.toLowerCase() !== hash) {
      throw uploadError(`Empreinte SHA-256 différente : reçu ${hash}, attendu ${expectedSha256.toLowerCase()}.`);
    }
    if (!(await this.deps.uploads.addChunk(session.id, { part: 1, content, sha256: hash, sizeBytes: size }))) {
      throw uploadError("Cette URL d'envoi a déjà servi.");
    }
    await this.deps.uploads.seal(session.id, { sha256: hash, sizeBytes: size });
    return this.summary(session.id, 1, content);
  }

  /** Contenu d'un envoi scellé, pour publier ou mettre à jour un artefact. */
  async resolveContent(user: User, uploadId: string): Promise<string> {
    const session = await this.getOwned(user, uploadId);
    if (session.status !== "sealed") {
      throw uploadError(
        "L'envoi n'est pas terminé : appelez finish_upload (ou envoyez le fichier sur l'URL signée) avant de publier.",
      );
    }
    return this.assemble(session.id);
  }

  // ─── Interne ────────────────────────────────────────────────────────────

  private assertCanPublish(user: User) {
    if (!canPublish(user)) {
      throw forbidden("Publier demande le rôle Auteur. Demandez-le à un administrateur de Sharetifact.");
    }
  }

  private async getOwned(user: User, uploadId: string): Promise<UploadSession> {
    this.assertCanPublish(user);
    const session = /^[0-9a-f-]{36}$/i.test(uploadId) ? await this.deps.uploads.findById(uploadId) : null;
    if (!session || session.userId !== user.id) throw notFound("Envoi introuvable");
    if (session.expiresAt <= this.deps.clock.now()) {
      throw uploadError(`Envoi expiré (validité ${UPLOAD_TTL_MINUTES} min) : recommencez avec start_upload.`);
    }
    return session;
  }

  private async getOpen(user: User, uploadId: string): Promise<UploadSession> {
    const session = await this.getOwned(user, uploadId);
    if (session.status !== "open") throw uploadError("Cet envoi est déjà terminé : il peut servir à publier.");
    return session;
  }

  private async assemble(uploadId: string): Promise<string> {
    const chunks = await this.deps.uploads.listChunks(uploadId);
    if (chunks.length === 0) throw uploadError("Aucun morceau reçu.");
    return chunks.map((c) => c.content).join("");
  }

  private chunkReceipt(part: number, hash: string, content: string, stats: { count: number; sizeBytes: number }) {
    return {
      part,
      chunkSha256: hash,
      receivedParts: stats.count,
      receivedBytes: stats.sizeBytes,
      chunkTail: preview(content).tail,
    };
  }

  private summary(uploadId: string, parts: number, content: string): UploadSummary {
    return { uploadId, parts, sizeBytes: bytes(content), sha256: sha256(content), ...preview(content) };
  }
}
