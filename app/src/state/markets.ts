/**
 * P7 data (B7.6): `api.get_markets` through the payload cache (etag →
 * `not_modified` most opens, API.md §2.5 / §2.13). Fetched when the Marchés
 * section is shown and on pull — never on the Home refresh (data budget).
 * Re-shown within MIN_GAP_MS → the cached copy, no call.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from './app';
import { useSharedData } from './data';
import { NetworkError } from '../lib/sync';
import type { Markets } from '../lib/markets';
import type { Freshness } from '../lib/home';

export const MIN_GAP_MS = 60_000;
let lastFetch = 0;

export function useMarkets(active: boolean) {
  const { api } = useApp();
  const d = useSharedData();
  const engine = d?.engine ?? null;
  const [data, setData] = useState<Markets | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [state, setState] = useState<Freshness>('fresh');
  const [loaded, setLoaded] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async (force: boolean) => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (engine) {
        const c = await engine.cached<Markets>('get_markets').catch(() => null);
        if (c) { setData(c.data); setFetchedAt(c.fetched_at); }
        if (!force && c && Date.now() - lastFetch < MIN_GAP_MS) return;
        const r = await engine.refresh<Markets>('get_markets');
        setData(r.data); setFetchedAt(r.fetched_at);
      } else {
        const r = await api.rpc<{ data: Markets }>('get_markets', { p_etag: null });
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
