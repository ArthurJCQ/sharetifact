import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { ContentStore } from "../../modules/artifacts/artifacts.js";

export interface S3StoreOptions {
  /** Point d'accès d'un service compatible S3 (Cloudflare R2, Scaleway, OVH, MinIO, GCS…). Vide : AWS. */
  endpoint?: string;
  region: string;
  /** Adresses https://hôte/bucket/clé plutôt que https://bucket.hôte/clé (MinIO, certains hébergeurs). */
  forcePathStyle: boolean;
}

/**
 * Bucket compatible S3. Identifiants par la chaîne habituelle du SDK AWS
 * (AWS_ACCESS_KEY_ID et AWS_SECRET_ACCESS_KEY, profil, rôle IAM…).
 * Les objets sont créés avec If-None-Match: * : un objet existant n'est jamais réécrit.
 */
export class S3ContentStore implements ContentStore {
  private readonly client: S3Client;

  constructor(
    private readonly bucket: string,
    options: S3StoreOptions | { client: S3Client },
  ) {
    this.client =
      "client" in options
        ? options.client
        : new S3Client({ endpoint: options.endpoint, region: options.region, forcePathStyle: options.forcePathStyle });
  }

  async put(key: string, body: string, contentType: string): Promise<void> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: "private, max-age=31536000, immutable",
          IfNoneMatch: "*",
        }),
      );
    } catch (err) {
      // 412 : l'objet existe déjà, avec le même contenu puisque la clé contient son empreinte.
      // Les services qui ne gèrent pas If-None-Match l'ignorent et réécrivent le même contenu.
      if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 412) throw err;
    }
  }

  async get(key: string): Promise<string> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!res.Body) throw new Error(`Objet vide : ${key}`);
    return res.Body.transformToString("utf-8");
  }
}
