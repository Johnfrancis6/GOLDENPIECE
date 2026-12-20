/**
 * `account-export` (API.md §2.10, DATA_MODEL §5): the caller's data as one JSON file in the private
 * `exports` bucket, answered as a signed URL valid 24 h. Sensitive action: the app gates it locally.
 * `{sweep: true}` with the cron secret (hourly pg_cron) deletes exports older than 24 h.
 */
import type { Deps } from "../_shared/deps.ts";
import { requireCron } from "../_shared/auth.ts";
import { json, serve } from "../_shared/http.ts";
import type { Storage } from "../_shared/storage.ts";

export const BUCKET = "exports";
export const TTL_S = 24 * 3600;

export function makeHandler(d: Deps & { storage: Storage; now?: () => Date }) {
  const now = d.now ?? (() => new Date());
  return serve(async (req, body) => {
    if (body.sweep === true) {
      await requireCron(req, d.rpc);
      const names = await d.rpc<string[]>("export_expired", { p_hours: 24 });
      await d.storage.remove(BUCKET, names ?? []);
      return json({ removed: names?.length ?? 0 });
    }
    const caller = await d.getCaller(req);
    const doc = await d.rpc<Record<string, unknown>>("export_data", { p_user_id: caller.id });
    const t = now();
    const stamp = t.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const path = `${caller.id}/goldenpiece-${stamp}-${crypto.randomUUID().slice(0, 8)}.json`;
    const text = JSON.stringify(doc);
    await d.storage.put(BUCKET, path, text);
    const url = await d.storage.sign(BUCKET, path, TTL_S);
    return json({ url, expires_at: new Date(t.getTime() + TTL_S * 1000).toISOString(), bytes: text.length });
  });
}
