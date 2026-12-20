/**
 * S6 data (B8.5).
 *  - `useAlertList('open' | 'all')`: paint from the local cache (SQLite
 *    `alerts` table for the open list, `kv` for the history first page), then
 *    `api.list_alerts`; history pages by cursor (S6 §3).
 *  - `useAlertDetail(id)`: cached `api.get_alert`, refreshed on Realtime and
 *    every 30 s while the screen is open (B14 §1 polling fallback).
 *  - Realtime: `data.tsx` already listens to `core.alerts` (RLS); every change
 *    calls `alertsChanged()`, which reloads the mounted lists / details.
 *  - `useAnswer`: B13 answers go through the outbox (`answer_alert`, replay
 *    route B8.5) and wait ≤ 1 s for the server; queued answers mark their
 *    alert "En attente" (C14) and are replayed with the other items.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useApp } from './app';
import { useSharedData } from './data';
import { enqueueAndWait, type SaveAnswer } from './outboxSave';
import { ApiError, NetworkError, type SyncEngine } from '../lib/sync';
import { answerArgs, type AlertDetail, type AlertItem } from '../lib/alerts';
import type { Freshness } from '../lib/home';
import { deviceId } from '../lib/platform/device';

export const POLL_MS = 30_000;

// ── change bus (Realtime → mounted screens) ────────────────────────────────
let version = 0;
const subs = new Set<() => void>();
export function alertsChanged() {
  version++;
  subs.forEach((f) => f());
}
function subscribe(f: () => void) {
  subs.add(f);
  return () => { subs.delete(f); };
}
export const useAlertsVersion = () => useSyncExternalStore(subscribe, () => version, () => version);

// ── local cache ─────────────────────────────────────────────────────────────
async function readOpen(engine: SyncEngine): Promise<AlertItem[] | null> {
  const rows = await engine.local.getAllAsync<{ body: string }>('select body from alerts order by created_at desc');
  const has = await engine.local.getFirstAsync<{ value: string }>("select value from kv where key = 'alerts.open.at'");
  return has ? rows.map((r) => JSON.parse(r.body) as AlertItem) : null;
}
async function writeOpen(engine: SyncEngine, items: AlertItem[]) {
  await engine.local.runAsync('delete from alerts');
  for (const a of items) await engine.local.runAsync('insert or replace into alerts (id, created_at, body) values (?, ?, ?)', a.id, a.created_at, JSON.stringify(a));
  await engine.local.runAsync("insert or replace into kv (key, value) values ('alerts.open.at', ?)", String(Date.now()));
}
async function readKv<T>(engine: SyncEngine, key: string): Promise<T | null> {
  const r = await engine.local.getFirstAsync<{ value: string }>('select value from kv where key = ?', key);
  return r ? (JSON.parse(r.value) as T) : null;
}
async function writeKv(engine: SyncEngine, key: string, v: unknown) {
  await engine.local.runAsync('insert or replace into kv (key, value) values (?, ?)', key, JSON.stringify(v));
}

type Page = { items: AlertItem[]; next_cursor: string | null };

export function useAlertList(status: 'open' | 'all', active = true) {
  const { api } = useApp();
  const d = useSharedData();
  const engine = d?.engine ?? null;
  const v = useAlertsVersion();
  const [items, setItems] = useState<AlertItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<Freshness>('fresh');
  const [loaded, setLoaded] = useState(false);
  const [more, setMore] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const n = ++seq.current;
    const live = () => n === seq.current;
    try {
      if (engine) {
        const c = status === 'open' ? await readOpen(engine).catch(() => null) : await readKv<Page>(engine, 'alerts.all').catch(() => null);
        const cItems = Array.isArray(c) ? c : c?.items ?? null;
        if (cItems && live()) setItems((x) => x ?? cItems);
      }
      const r = await api.rpc<Page>('list_alerts', { p_status: status, p_cursor: null }, 0);
      if (!live()) return;
      setItems(r.items); setCursor(r.next_cursor); setState('fresh');
      if (engine) await (status === 'open' ? writeOpen(engine, r.items) : writeKv(engine, 'alerts.all', r)).catch(() => {});
    } catch (e) {
      if (live()) setState(e instanceof NetworkError ? 'offline' : 'error');
    } finally {
      if (live()) setLoaded(true);
    }
  }, [api, engine, status]);

  const ready = !!d || !engine;
  useEffect(() => {
    if (!active || !ready) return;
    const id = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(id);
  }, [active, ready, load, v]);

  const loadMore = useCallback(async () => {
    if (!cursor || more) return;
    setMore(true);
    try {
      const r = await api.rpc<Page>('list_alerts', { p_status: status, p_cursor: cursor }, 0);
      setItems((x) => [...(x ?? []), ...r.items.filter((a) => !(x ?? []).some((b) => b.id === a.id))]);
      setCursor(r.next_cursor);
    } catch { /* keep what is shown; the next scroll retries */ } finally { setMore(false); }
  }, [api, cursor, more, status]);

  return { items, state, loading: !loaded && !items, reload: load, loadMore, hasMore: !!cursor };
}

export function useAlertDetail(id: string, poll = false) {
  const { api } = useApp();
  const d = useSharedData();
  const engine = d?.engine ?? null;
  const v = useAlertsVersion();
  const [data, setData] = useState<AlertDetail | null>(null);
  const [state, setState] = useState<Freshness | 'missing'>('fresh');
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const n = ++seq.current;
    const live = () => n === seq.current;
    try {
      if (engine) {
        const c = await readKv<{ at: number; a: AlertDetail }>(engine, `alert:${id}`).catch(() => null);
        if (c && live()) { setData((x) => x ?? c.a); setFetchedAt((x) => x ?? c.at); }
      }
      const r = await api.rpc<AlertDetail>('get_alert', { p_id: id }, 0);
      if (!live()) return;
      const at = Date.now();
      setData(r); setFetchedAt(at); setState('fresh');
      if (engine) await writeKv(engine, `alert:${id}`, { at, a: r }).catch(() => {});
    } catch (e) {
      if (!live()) return;
      const nf = e instanceof ApiError && /not_found/.test(e.messageKey);
      setState(e instanceof NetworkError ? 'offline' : nf ? 'missing' : 'error');
    } finally {
      if (live()) setLoaded(true);
    }
  }, [api, engine, id]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [load, v, tick]);
  useEffect(() => {
    if (!poll) return;
    const t = setInterval(() => setTick((x) => x + 1), POLL_MS);
    return () => clearInterval(t);
  }, [poll]);

  return { data, setData, state, fetchedAt, loading: !loaded && !data, reload: load };
}

/** Alert ids whose answer waits in the outbox (C14 "En attente"). */
export function usePendingAnswers(): Set<string> {
  const d = useSharedData();
  const engine = d?.engine ?? null;
  const [ids, setIds] = useState<Set<string>>(new Set());
  const sub = useCallback((f: () => void) => {
    if (!engine) return () => {};
    const a = engine.onLocal(f);
    const b = engine.onReplay(() => f());
    return () => { a(); b(); };
  }, [engine]);
  const localV = useSyncExternalStore(sub, () => engine?.localVersion ?? 0, () => 0);
  const v = useAlertsVersion();
  useEffect(() => {
    if (!engine) return;
    let live = true;
    void engine.pending().then((items) => {
      if (!live) return;
      setIds(new Set(items.filter((i) => i.rpc === 'answer_alert' && i.state === 'queued')
        .map((i) => (JSON.parse(i.args) as { alert_id: string }).alert_id)));
    }).catch(() => {});
    return () => { live = false; };
  }, [engine, localV, v]);
  return ids;
}

/** Send a B13 answer (after the sensitive-action gate). */
export function useAnswer() {
  const { api } = useApp();
  const d = useSharedData();
  const engine = d?.engine ?? null;
  return useCallback(async (alertId: string, answer: 'me' | 'not_me'): Promise<SaveAnswer | 'queued'> => {
    const dev = await deviceId().catch(() => null);
    const args = answerArgs(alertId, answer, dev);
    if (!engine) {
      // web preview without SQLite: direct call
      try {
        await api.rpc('answer_alert', { p_client_id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`, p_alert_id: alertId, p_answer: answer, p_device_id: dev }, 0);
        return { kind: 'applied' };
      } catch (e) {
        return e instanceof NetworkError ? 'queued' : { kind: 'rejected', reason: e instanceof ApiError ? e.messageKey : undefined };
      }
    }
    const { answer: a } = await enqueueAndWait(engine, 'answer_alert', args);
    engine.touch();
    if (a?.kind === 'applied') alertsChanged();
    return a ?? 'queued';
  }, [api, engine]);
}
