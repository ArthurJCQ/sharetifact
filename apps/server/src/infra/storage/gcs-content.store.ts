import { Storage } from "@google-cloud/storage";
import type { ContentStore } from "../../modules/artifacts/artifacts.js";

/**
 * Bucket Google Cloud Storage. Authentification par les identifiants Google par défaut (ADC).
 * Les objets sont créés avec la précondition ifGenerationMatch=0 : un objet existant n'est jamais réécrit.
 */
export class GcsContentStore implements ContentStore {
  private readonly bucket;

  constructor(bucketName: string, options: { universeDomain?: string } = {}) {
    const storage = new Storage(options.universeDomain ? { universeDomain: options.universeDomain } : {});
    this.bucket = storage.bucket(bucketName);
  }

  async put(key: string, body: string, contentType: string): Promise<void> {
    try {
      await this.bucket.file(key).save(body, {
        contentType,
        resumable: false,
        preconditionOpts: { ifGenerationMatch: 0 },
        metadata: { cacheControl: "private, max-age=31536000, immutable" },
      });
    } catch (err) {
      // 412 : l'objet existe déjà, avec le même contenu puisque la clé contient son empreinte.
      if ((err as { code?: number }).code !== 412) throw err;
    }
  }

  async get(key: string): Promise<string> {
    const [buffer] = await this.bucket.file(key).download();
    return buffer.toString("utf8");
  }
}
