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

  return { data, fetchedAt, state, loading: !loaded && !data, reload: () => load(true) };
}
