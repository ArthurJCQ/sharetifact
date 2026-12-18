export type UploadStatus = "open" | "sealed";

export interface UploadSession {
  id: string;
  userId: string;
  status: UploadStatus;
  sha256: string | null;
  sizeBytes: number | null;
  expiresAt: Date;
}

export interface UploadChunk {
  part: number;
  content: string;
  sha256: string;
  sizeBytes: number;
}

export interface UploadRepository {
  create(input: { userId: string; expiresAt: Date; urlTokenHash: string | null }): Promise<UploadSession>;
  findById(id: string): Promise<UploadSession | null>;
  findByUrlToken(tokenHash: string): Promise<UploadSession | null>;
  /** Morceaux reçus, triés par numéro. */
  listChunks(uploadId: string): Promise<UploadChunk[]>;
  /** Métadonnées des morceaux, sans le contenu. */
  chunkStats(uploadId: string): Promise<{ count: number; sizeBytes: number }>;
  findChunk(uploadId: string, part: number): Promise<UploadChunk | null>;
  /** Ajoute un morceau. Renvoie false si ce numéro existe déjà (envoi concurrent). */
  addChunk(uploadId: string, chunk: UploadChunk): Promise<boolean>;
  /** Scelle un envoi ouvert. Renvoie false s'il ne l'était plus. */
  seal(uploadId: string, input: { sha256: string; sizeBytes: number }): Promise<boolean>;
  deleteExpired(now: Date): Promise<void>;
}
