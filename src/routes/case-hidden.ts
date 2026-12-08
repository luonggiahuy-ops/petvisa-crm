import { Hono } from "hono";
import type { AppUser } from "../lib/types";
import {
  canRestoreHiddenCase,
  getHidden,
  hideOverdueCase,
  restoreHiddenCase,
} from "../lib/case-hidden";

type AppEnv = { Bindings: Env; Variables: { user: AppUser } };

export const caseHidden = new Hono<AppEnv>();

caseHidden.post("/:id/hide-overdue", async (c) => {
  const body = await c.req.json<{ reason?: string }>().catch(() => ({ reason: undefined }));
  try {
    const data = await hideOverdueCase(
      c.env.DB,
      c.get("user"),
      c.req.param("id"),
      body.reason ? String(body.reason) : null,
      c.req.raw,
    );
    return c.json({ ok: true, data });
  } catch (err) {
    const status = (err as Error & { status?: number }).status || 400;
    return c.json({ ok: false, error: (err as Error).message }, status as 400);
  }
});

caseHidden.post("/:id/restore-hidden", async (c) => {
  try {
    const data = await restoreHiddenCase(c.env.DB, c.get("user"), c.req.param("id"), c.req.raw);
    return c.json({ ok: true, data });
  } catch (err) {
    const status = (err as Error & { status?: number }).status || 400;
    return c.json({ ok: false, error: (err as Error).message }, status as 400);
  }
});

caseHidden.get("/:id/hidden", async (c) => {
  const user = c.get("user");
  const hid = await getHidden(c.env.DB, c.req.param("id"));
  return c.json({ ok: true, data: { hidden: Boolean(hid), ...(hid || {}), can_restore: Boolean(hid) && canRestoreHiddenCase(user) } });
});
