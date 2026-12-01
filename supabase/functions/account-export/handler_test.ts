/** account-export / account-delete with a fake database and storage (no network). */
import { assert, assertEquals } from "@std/assert";
import type { Deps } from "../_shared/deps.ts";
import { ApiError } from "../_shared/http.ts";
import type { Storage } from "../_shared/storage.ts";
import { RpcError } from "../_shared/supabase_env.ts";
import { makeHandler as exportH } from "./handler.ts";
import { makeHandler as deleteH } from "../account-delete/handler.ts";

type Log = string[];

function deps(answers: Record<string, (args: any) => unknown>, log: Log, failRemove = false) {
  const storage: Storage = {
    put: (b, p, body) => (log.push(`put ${b}/${p} ${body.length}`), Promise.resolve()),
    sign: (
      b,
      p,
      s,
    ) => (log.push(`sign ${b}/${p} ${s}`),
      Promise.resolve(`https://x/storage/v1/object/sign/${b}/${p}?token=t`)),
    remove: (b, ps) =>
      failRemove
        ? Promise.reject(new Error("down"))
        : (log.push(`remove ${b} ${ps.join(",")}`), Promise.resolve()),
  };
  const d: Deps & { storage: Storage; now: () => Date } = {
    storage,
    now: () => new Date("2026-12-01T10:00:00Z"),
    rpc: (name, args) => {
      log.push(`rpc ${name} ${JSON.stringify(args)}`);
      const f = answers[name];
      if (!f) return Promise.reject(new Error("unexpected rpc " + name));
      try {
        return Promise.resolve(f(args) as any);
      } catch (e) {
        return Promise.reject(e);
      }
    },
    getCaller: (req) =>
      req.headers.get("authorization")
        ? Promise.resolve({ id: "u1", isAnonymous: false })
        : Promise.reject(new ApiError("UNAUTHORIZED", "auth.missing")),
  };
  return d;
}

const post = (body: unknown, headers: Record<string, string> = { authorization: "Bearer t" }) =>
  new Request("http://x/fn", { method: "POST", body: JSON.stringify(body), headers });

Deno.test("export: uploads under the caller's folder, signs 24 h, answers url + expires_at", async () => {
  const log: Log = [];
  const r = await exportH(deps({ export_data: () => ({ format: "goldenpiece-export" }) }, log))(post({}));
  assertEquals(r.status, 200);
  const j = await r.json();
  assertEquals(j.expires_at, "2026-12-02T10:00:00.000Z");
  assert(j.url.startsWith("https://x/storage/v1/object/sign/exports/u1/goldenpiece-20261201T100000Z-"));
  assertEquals(log[0], 'rpc export_data {"p_user_id":"u1"}');
  assert(log[1].startsWith("put exports/u1/goldenpiece-"));
  assert(log[2].endsWith(" 86400"));
});

Deno.test("export: 401 without token; RPC errors (demo 403, 429) pass through, nothing uploaded", async () => {
  assertEquals((await exportH(deps({}, []))(post({}, {}))).status, 401);
  const log: Log = [];
  const r = await exportH(deps({
    export_data: () => {
      throw new RpcError(429, { code: "RATE_LIMITED", message: "rate.limited", details: null, hint: "3600" });
    },
  }, log))(post({}));
  assertEquals(r.status, 429);
  assertEquals(r.headers.get("Retry-After"), "3600");
  assertEquals(log.filter((l) => l.startsWith("put")), []);
});

Deno.test("export sweep: needs the cron secret, removes the expired names", async () => {
  const log: Log = [];
  const ans = {
    cron_secret_ok: (a: any) => a.p_secret === "s",
    export_expired: () => ["u1/a.json", "u2/b.json"],
  };
  assertEquals((await exportH(deps(ans, log))(post({ sweep: true }, { "x-gp-cron": "bad" }))).status, 403);
  const r = await exportH(deps(ans, log))(post({ sweep: true }, { "x-gp-cron": "s" }));
  assertEquals(await r.json(), { removed: 2 });
  assert(log.includes("remove exports u1/a.json,u2/b.json"));
});

Deno.test("delete: needs the typed word; deletes, then removes the export files", async () => {
  const ans = { account_delete: () => ({ deleted: true, files: ["u1/a.json"] }) };
  assertEquals((await deleteH(deps(ans, []))(post({ confirm: "supprimer" }))).status, 400);
  assertEquals((await deleteH(deps(ans, []))(post({}))).status, 400);
  assertEquals((await deleteH(deps(ans, []))(post({ confirm: "SUPPRIMER" }, {}))).status, 401);
  const log: Log = [];
  const r = await deleteH(deps(ans, log))(post({ confirm: "SUPPRIMER" }));
  assertEquals(await r.json(), { deleted: true, files_left: 0 });
  assertEquals(log, ['rpc account_delete {"p_user_id":"u1"}', "remove exports u1/a.json"]);
  const en = await deleteH(deps(ans, []))(post({ confirm: "DELETE" }));
  assertEquals(en.status, 200);
});

Deno.test("delete: storage down after the account is gone still answers deleted", async () => {
  const ans = { account_delete: () => ({ deleted: true, files: ["u1/a.json"] }) };
  const r = await deleteH(deps(ans, [], true))(post({ confirm: "SUPPRIMER" }));
  assertEquals(await r.json(), { deleted: true, files_left: 1 });
});
