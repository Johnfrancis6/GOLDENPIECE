/**
 * `account-delete` (API.md §2.10): deletes the caller's account. Body `{confirm: "SUPPRIMER"}` (the typed word,
 * French or English "DELETE" accepted). The database deletes the auth user (every row cascades) and answers the
 * caller's export files, removed here. Sensitive action: the app gates it locally.
 */
import type { Deps } from "../_shared/deps.ts";
import { ApiError, json, serve } from "../_shared/http.ts";
import type { Storage } from "../_shared/storage.ts";
import { BUCKET } from "../account-export/handler.ts";

export const CONFIRM_WORDS = ["SUPPRIMER", "DELETE"];

export function makeHandler(d: Deps & { storage: Storage }) {
  return serve(async (req, body) => {
    const caller = await d.getCaller(req);
    if (typeof body.confirm !== "string" || !CONFIRM_WORDS.includes(body.confirm.trim())) {
      throw new ApiError("INVALID", "delete.confirm");
    }
    const r = await d.rpc<{ deleted: boolean; files: string[] }>("account_delete", { p_user_id: caller.id });
    let filesLeft = 0;
    try {
      await d.storage.remove(BUCKET, r.files ?? []);
    } catch (e) {
      // the account is gone; leftover files expire with the hourly sweep
      console.error(e);
      filesLeft = r.files?.length ?? 0;
    }
    return json({ deleted: r.deleted, files_left: filesLeft });
  });
}
