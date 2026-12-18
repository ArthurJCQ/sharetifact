import type { Database } from "../../../db/client.js";
import { auditLog } from "../../../db/schema.js";
import type { AuditEvent, AuditLog } from "../audit.js";

export class DrizzleAuditLog implements AuditLog {
  constructor(private readonly db: Database) {}

  async record(event: AuditEvent): Promise<void> {
    await this.db.insert(auditLog).values(event);
  }
}
