import { randomUUID } from "node:crypto";
import type { UploadChunk, UploadRepository, UploadSession } from "../uploads.js";

type Row = UploadSession & { urlTokenHash: string | null; chunks: Map<number, UploadChunk> };

/** Implémentation en mémoire, pour les tests. */
export class MemoryUploadRepository implements UploadRepository {
  readonly rows = new Map<string, Row>();

  private view({ urlTokenHash: _hash, chunks: _chunks, ...session }: Row): UploadSession {
    return { ...session };
  }

  async create(input: { userId: string; expiresAt: Date; urlTokenHash: string | null }) {
    const row: Row = { id: randomUUID(), status: "open", sha256: null, sizeBytes: null, chunks: new Map(), ...input };
    this.rows.set(row.id, row);
    return this.view(row);
  }
  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? this.view(row) : null;
  }
  async findByUrlToken(tokenHash: string) {
    const row = [...this.rows.values()].find((r) => r.urlTokenHash === tokenHash);
    return row ? this.view(row) : null;
  }
  async listChunks(uploadId: string) {
    return [...(this.rows.get(uploadId)?.chunks.values() ?? [])].sort((a, b) => a.part - b.part);
  }
  async chunkStats(uploadId: string) {
    const chunks = await this.listChunks(uploadId);
    return { count: chunks.length, sizeBytes: chunks.reduce((n, c) => n + c.sizeBytes, 0) };
  }
  async findChunk(uploadId: string, part: number) {
    return this.rows.get(uploadId)?.chunks.get(part) ?? null;
  }
  async addChunk(uploadId: string, chunk: UploadChunk) {
    const row = this.rows.get(uploadId);
    if (!row || row.chunks.has(chunk.part)) return false;
    row.chunks.set(chunk.part, chunk);
    return true;
  }
  async seal(uploadId: string, input: { sha256: string; sizeBytes: number }) {
    const row = this.rows.get(uploadId);
    if (!row || row.status !== "open") return false;
    Object.assign(row, input, { status: "sealed" });
    return true;
  }
  async deleteExpired(now: Date) {
    for (const [id, row] of this.rows) if (row.expiresAt <= now) this.rows.delete(id);
  }
}
