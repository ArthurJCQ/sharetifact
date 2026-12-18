import { and, asc, count, eq, lte, sql } from "drizzle-orm";
import type { Database } from "../../../db/client.js";
import { uploadChunks, uploadSessions } from "../../../db/schema.js";
import type { UploadChunk, UploadRepository } from "../uploads.js";

const sessionColumns = {
  id: uploadSessions.id,
  userId: uploadSessions.userId,
  status: uploadSessions.status,
  sha256: uploadSessions.sha256,
  sizeBytes: uploadSessions.sizeBytes,
  expiresAt: uploadSessions.expiresAt,
};

export class DrizzleUploadRepository implements UploadRepository {
  constructor(private readonly db: Database) {}

  async create(input: { userId: string; expiresAt: Date; urlTokenHash: string | null }) {
    const [row] = await this.db.insert(uploadSessions).values(input).returning(sessionColumns);
    if (!row) throw new Error("Création de l'envoi échouée");
    return row;
  }

  async findById(id: string) {
    const [row] = await this.db.select(sessionColumns).from(uploadSessions).where(eq(uploadSessions.id, id)).limit(1);
    return row ?? null;
  }

  async findByUrlToken(tokenHash: string) {
    const [row] = await this.db
      .select(sessionColumns)
      .from(uploadSessions)
      .where(eq(uploadSessions.urlTokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  }

  listChunks(uploadId: string): Promise<UploadChunk[]> {
    return this.db
      .select({
        part: uploadChunks.part,
        content: uploadChunks.content,
        sha256: uploadChunks.sha256,
        sizeBytes: uploadChunks.sizeBytes,
      })
      .from(uploadChunks)
      .where(eq(uploadChunks.uploadId, uploadId))
      .orderBy(asc(uploadChunks.part));
  }

  async chunkStats(uploadId: string) {
    const [row] = await this.db
      .select({ count: count(), sizeBytes: sql<string>`coalesce(sum(${uploadChunks.sizeBytes}), 0)` })
      .from(uploadChunks)
      .where(eq(uploadChunks.uploadId, uploadId));
    return { count: Number(row?.count ?? 0), sizeBytes: Number(row?.sizeBytes ?? 0) };
  }

  async findChunk(uploadId: string, part: number) {
    const [row] = await this.db
      .select({
        part: uploadChunks.part,
        content: uploadChunks.content,
        sha256: uploadChunks.sha256,
        sizeBytes: uploadChunks.sizeBytes,
      })
      .from(uploadChunks)
      .where(and(eq(uploadChunks.uploadId, uploadId), eq(uploadChunks.part, part)))
      .limit(1);
    return row ?? null;
  }

  async addChunk(uploadId: string, chunk: UploadChunk) {
    const rows = await this.db
      .insert(uploadChunks)
      .values({ uploadId, ...chunk })
      .onConflictDoNothing()
      .returning({ part: uploadChunks.part });
    return rows.length > 0;
  }

  async seal(uploadId: string, input: { sha256: string; sizeBytes: number }) {
    const rows = await this.db
      .update(uploadSessions)
      .set({ ...input, status: "sealed" })
      .where(and(eq(uploadSessions.id, uploadId), eq(uploadSessions.status, "open")))
      .returning({ id: uploadSessions.id });
    return rows.length > 0;
  }

  async deleteExpired(now: Date) {
    await this.db.delete(uploadSessions).where(lte(uploadSessions.expiresAt, now));
  }
}
