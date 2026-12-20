/**
 * P1 data (B8.1): `api.get_portfolio` through the payload cache (etag →
 * `not_modified` on most opens). Cached copy shown at once; fetched when the
 * Portefeuille section is shown (not again within MIN_GAP_MS) and on pull.
 * Same shape as useMarkets (B7.6).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from './app';
import { useSharedData } from './data';
import { NetworkError } from '../lib/sync';
import type { Portfolio } from '../lib/portfolio';
import type { Freshness } from '../lib/home';
import { P1_RPCS, outboxRowKey } from '../lib/holdings';

export const MIN_GAP_MS = 60_000;
let lastFetch = 0;

export function usePortfolio(active: boolean) {
  const { api } = useApp();
  const d = useSharedData();
  const engine = d?.engine ?? null;
  const [data, setData] = useState<Portfolio | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [state, setState] = useState<Freshness>('fresh');
  const [loaded, setLoaded] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async (force: boolean) => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (engine) {
        const c = await engine.cached<Portfolio>('get_portfolio').catch(() => null);
        if (c) { setData(c.data); setFetchedAt(c.fetched_at); }
        if (!force && c && Date.now() - lastFetch < MIN_GAP_MS) return;
        const r = await engine.refresh<Portfolio>('get_portfolio');
        setData(r.data); setFetchedAt(r.fetched_at);
      } else {
        const r = await api.rpc<{ data: Portfolio }>('get_portfolio', { p_etag: null });
        setData(r.data); setFetchedAt(Date.now());
      }
      lastFetch = Date.now();
      setState('fresh');
    } catch (e) {
      setState(e instanceof NetworkError ? 'offline' : 'error');
    } finally {
      busy.current = false;
      setLoaded(true);
    }
  }, [api, engine]);

  const ready = !!d;
  useEffect(() => {
    if (!active || !ready) return;
    const id = setTimeout(() => { void load(false); }, 0);
    return () => clearTimeout(id);
  }, [active, ready, load]);

  // P1 items in the outbox (P3 trades B8.2, P4 real estate / P5 debts B8.3): queued → "En attente" on the row
  // (key = instrument id, property id or debt id); refused → C8 banner opening its form; applied → reload
  const [outbox, setOutbox] = useState<{ pending: Set<string>; rejected: { client_id: string; rpc: string; key: string | null } | null }>({ pending: new Set(), rejected: null });
  const readOutbox = useCallback(async () => {
    if (!engine) return;
    const items = (await engine.pending().catch(() => [])).filter((x) => (P1_RPCS as readonly string[]).includes(x.rpc));
    const key = (x: { rpc: string; args: string }) => { try { return outboxRowKey(x.rpc, JSON.parse(x.args) as Record<string, unknown>); } catch { return null; } };
    const pending = new Set(items.filter((x) => x.state === 'queued').map(key).filter((k): k is string => !!k));
    const r = items.find((x) => x.state === 'rejected');
    setOutbox({ pending, rejected: r ? { client_id: r.client_id, rpc: r.rpc, key: key(r) } : null });
  }, [engine]);
  useEffect(() => {
    if (!engine || !active) return;
    const first = setTimeout(() => { void readOutbox(); }, 0);
    const off = engine.onReplay((e) => {
      if (!(P1_RPCS as readonly string[]).includes(e.rpc)) return;
      void readOutbox();
      if (e.kind !== 'rejected') void load(true);
    });
    return () => { clearTimeout(first); off(); };
  }, [engine, active, readOutbox, load]);

  return {
    data, fetchedAt, state, loading: !loaded && !data, reload: () => { void readOutbox(); return load(true); },
    pendingRows: outbox.pending, rejected: outbox.rejected, readOutbox,
  };
}
