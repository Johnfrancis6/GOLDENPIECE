/**
 * B7 "Done": data ≤ 1 MB/day — web measurement of the app's sync payloads
 * against goldenpiece-dev (DEVICE_TEST #8 is the 2-day phone run).
 *   node scripts/data-budget.mjs [persona=dakar_salaried]
 * 1. anonymous demo user (account-demo-start), 2. first sync exactly as the
 * app does it (bootstrap, get_home, sync_transactions pages of 200,
 * get_categories, get_budgets, get_markets), 3. one open with every etag
 * (what most opens cost), 4. one open where Home and markets changed,
 * 5. a day model: 10 opens, worst case = Home + markets new on every open,
 * + provider-sync (pull) twice. Sizes: response body raw and gzip (what the
 * phone downloads; Supabase answers gzip), plus a fixed per-call header cost.
 * Prints JSON; no secret, the demo user is left on dev (cleaned by the demo TTL).
 */
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env = JSON.parse(readFileSync(new URL('../src/data/env.dev.json', import.meta.url), 'utf8'));
const persona = process.argv[2] ?? 'dakar_salaried';
// request headers (JWT ≈ 1 KB, apikey, content-type) + response headers, measured once below
let HEADER_BYTES = 0;

const sb = createClient(env.supabaseUrl, env.supabasePublishableKey, { auth: { persistSession: false } });
const { data: anon, error: e1 } = await sb.auth.signInAnonymously();
if (e1) throw e1;
const jwt = anon.session.access_token;
const { error: e2 } = await sb.functions.invoke('account-demo-start', { body: { persona, lang: 'fr', country: 'SN' } });
if (e2) throw new Error(`demo-start ${e2.message}`);

const calls = [];
async function rpc(name, args, tag) {
  const body = JSON.stringify(args);
  const res = await fetch(`${env.supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST', body,
    headers: { apikey: env.supabasePublishableKey, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json', 'Content-Profile': 'api', 'Accept-Profile': 'api' },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name} ${res.status} ${text.slice(0, 200)}`);
  if (!HEADER_BYTES) {
    const resH = [...res.headers].reduce((n, [k, v]) => n + k.length + v.length + 4, 0);
    HEADER_BYTES = 250 + jwt.length + env.supabasePublishableKey.length + resH; // request line + headers ≈ 250 + tokens
  }
  const row = { tag, rpc: name, req: body.length, raw: text.length, gz: gzipSync(text).length, hdr: HEADER_BYTES };
  calls.push(row);
  return JSON.parse(text);
}

const etags = {};
async function screen(name, tag, args = {}) {
  const r = await rpc(name, { ...args, p_etag: etags[name] ?? null }, tag);
  if (r.etag) etags[name] = r.etag;
  return r;
}
let cursor = null;
async function syncTx(tag) {
  let pages = 0, rows = 0;
  for (;;) {
    const r = await rpc('sync_transactions', { p_cursor: cursor, p_limit: 200 }, tag);
    pages++; rows += r.items.length;
    if (r.next_cursor) cursor = r.next_cursor;
    if (!r.has_more) break;
  }
  return { pages, rows };
}
async function open(tag) {
  await screen('bootstrap', tag);
  await screen('get_home', tag);
  const tx = await syncTx(tag);
  await screen('get_categories', tag);
  await screen('get_budgets', tag);
  await screen('get_markets', tag);
  return tx;
}

const first = await open('first');
const quiet = await open('quiet'); // every etag sent: not_modified expected
const forced = async (tag) => { delete etags.get_home; delete etags.get_markets; return open(tag); };
const changed = await forced('changed');
const pull = await fetch(`${env.supabaseUrl}/functions/v1/provider-sync`, { method: 'POST', body: '{}', headers: { apikey: env.supabasePublishableKey, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' } });
const pullBody = await pull.text();
const afterPull = await open('afterPull');

const sum = (tag, k) => calls.filter((c) => c.tag === tag).reduce((n, c) => n + c[k] + (k === 'gz' ? c.hdr + c.req : 0), 0);
const kb = (n) => +(n / 1024).toFixed(1);
const perRpc = {};
for (const c of calls.filter((x) => x.tag === 'first' || x.tag === 'changed')) {
  const p = (perRpc[`${c.rpc}:${c.tag}`] ??= { calls: 0, raw: 0, gz: 0 });
  p.calls++; p.raw += c.raw; p.gz += c.gz;
}
for (const v of Object.values(perRpc)) { v.raw = kb(v.raw); v.gz = kb(v.gz); }
const notModified = calls.filter((c) => c.tag === 'quiet').map((c) => `${c.rpc} ${c.raw} B`);
// day model (worst case): 10 opens, each with Home + markets new; 2 pulls (provider-sync ≈ its body + headers)
const dayGz = 10 * sum('changed', 'gz') + 2 * (pullBody.length + HEADER_BYTES) + 2 * (sum('afterPull', 'gz') - sum('changed', 'gz'));
console.log(JSON.stringify({
  persona, header_bytes_per_call: HEADER_BYTES,
  first_sync: { rows: first.rows, pages: first.pages, raw_kb: kb(sum('first', 'raw')), wire_kb: kb(sum('first', 'gz')) },
  open_not_modified: { wire_kb: kb(sum('quiet', 'gz')), bodies: notModified },
  open_home_markets_new: { wire_kb: kb(sum('changed', 'gz')) },
  after_pull: { new_rows: afterPull.rows, wire_kb: kb(sum('afterPull', 'gz')) },
  per_rpc: perRpc,
  day_worst_case_kb: kb(dayGz), day_typical_kb: kb(2 * sum('changed', 'gz') + 8 * sum('quiet', 'gz') + 2 * (pullBody.length + HEADER_BYTES)),
  two_days_worst_kb: kb(2 * dayGz), budget_kb_per_day: 1024,
}, null, 1));
