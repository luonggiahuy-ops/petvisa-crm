import type { AppUser } from "./types";
import { newId, nowIso } from "./ids";

export async function writeAudit(
  db: D1Database,
  opts: {
    user?: AppUser | null;
    action: string;
    entityType: string;
    entityId: string;
    caseId?: string | null;
    summary?: string | null;
    before?: unknown;
    after?: unknown;
    request?: Request;
  },
): Promise<void> {
  const ip =
    opts.request?.headers.get("cf-connecting-ip") ??
    opts.request?.headers.get("x-forwarded-for") ??
    null;
  await db
    .prepare(
      `INSERT INTO activity_logs (
        id, actor_user_id, action, entity_type, entity_id, case_id,
        summary, before_json, after_json, ip, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      newId("aud"),
      opts.user?.id ?? null,
      opts.action,
      opts.entityType,
      opts.entityId,
      opts.caseId ?? null,
      opts.summary ?? null,
      opts.before ? JSON.stringify(opts.before) : null,
      opts.after ? JSON.stringify(opts.after) : null,
      ip,
      nowIso(),
    )
    .run();
}
