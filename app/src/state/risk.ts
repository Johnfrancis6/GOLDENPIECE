/**
 * P8 / P9 data (B8.4).
 *  - `useRisk`: `api.get_risk` through the payload cache (etag), like
 *    usePortfolio; `setThreshold` calls `api.set_concentration_threshold`
 *    online (a setting, not an outbox item: the answer changes the screen).
 *  - `usePerformance`: `api.get_performance(period)` through the payload cache
 *    per period; a custom period calls `api.get_performance_custom` live
 *    (not cached; old values do not stay — S4 §4).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from './app';
import { useSharedData } from './data';
import { ApiError, NetworkError } from '../lib/sync';
import type { Freshness } from '../lib/home';
import type { Performance, Period, Risk } from '../lib/risk';

export const MIN_GAP_MS = 60_000;
let lastRisk = 0;
const lastPerf = new Map<string, number>();

function useCachedRpc<D>(rpc: string, params: Record<string, unknown> | undefined, active: boolean, gap: () => number, mark: () => void) {
  const { api } = useApp();
  const d = useSharedData();
  const engine = d?.engine ?? null;
  const [data, setData] = useState<D | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [state, setState] = useState<Freshness>('fresh');
  const [loaded, setLoaded] = useState(false);
  const seq = useRef(0);
  const key = JSON.stringify(params ?? null);

  const load = useCallback(async (force: boolean) => {
    const n = ++seq.current;
    const live = () => n === seq.current;
    const p = JSON.parse(key) as Record<string, unknown> | null ?? undefined;
    try {
      if (engine) {
        const c = await engine.cached<D>(rpc, p).catch(() => null);
        if (c && live()) { setData(c.data); setFetchedAt(c.fetched_at); }
        if (!force && c && Date.now() - gap() < MIN_GAP_MS) return;
        const r = await engine.refresh<D>(rpc, p);
        if (live()) { setData(r.data); setFetchedAt(r.fetched_at); }
      } else {
        const r = await api.rpc<{ data: D }>(rpc, { ...(p ?? {}), p_etag: null });
        if (live()) { setData(r.data); setFetchedAt(Date.now()); }
      }
      mark();
      if (live()) setState('fresh');
    } catch (e) {
      if (live()) setState(e instanceof NetworkError ? 'offline' : 'error');
    } finally {
      if (live()) setLoaded(true);
    }
  // gap / mark are module-level readers, stable per rpc
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, engine, rpc, key]);

  const ready = !!d;
  useEffect(() => {
    if (!active || !ready) return;
    const id = setTimeout(() => { void load(false); }, 0);
    return () => clearTimeout(id);
  }, [active, ready, load]);

  return { data, setData, fetchedAt, state, loading: !loaded && !data, reload: () => load(true) };
}

export function useRisk(active: boolean) {
  const { api } = useApp();
  const r = useCachedRpc<Risk>('get_risk', undefined, active, () => lastRisk, () => { lastRisk = Date.now(); });
  const { setData, reload } = r;
  /** Online only. Returns 'ok' | 'offline' | 'error'. The concentration block of the answer replaces the shown one at once. */
  const setThreshold = useCallback(async (pct: number): Promise<'ok' | 'offline' | 'error'> => {
    try {
      const res = await api.rpc<{ status: string; threshold_pct: number; concentration: Risk['concentration'] }>('set_concentration_threshold', { p_pct: pct });
      setData((x) => (x ? { ...x, concentration: res.concentration ?? { ...x.concentration, threshold_pct: res.threshold_pct } } : x));
      void reload(); // etag changed: refresh the cache copy
      return 'ok';
    } catch (e) {
      return e instanceof NetworkError ? 'offline' : 'error';
    }
  }, [api, setData, reload]);
  return { ...r, setThreshold };
}

export type CustomRange = { from: string; to: string };
export type CustomState = 'idle' | 'loading' | 'ok' | 'offline' | 'rateLimited' | 'error';

export function usePerformance(active: boolean, period: Period, custom: CustomRange | null) {
  const { api } = useApp();
  const fixed: Exclude<Period, 'custom'> = period === 'custom' ? 'YTD' : period;
  const c = useCachedRpc<Performance>('get_performance', { p_period: fixed }, active && period !== 'custom',
    () => lastPerf.get(fixed) ?? 0, () => { lastPerf.set(fixed, Date.now()); });

  const [cData, setCData] = useState<Performance | null>(null);
  const [cState, setCState] = useState<CustomState>('idle');
  const [cAt, setCAt] = useState<number | null>(null);
  const cSeq = useRef(0);
  const loadCustom = useCallback(async (r: CustomRange) => {
    const n = ++cSeq.current;
    setCData(null); setCState('loading');
    try {
      const res = await api.rpc<{ as_of: string; data: Performance }>('get_performance_custom', { p_from: r.from, p_to: r.to });
      if (n === cSeq.current) { setCData(res.data); setCAt(Date.now()); setCState('ok'); }
    } catch (e) {
      if (n !== cSeq.current) return;
      setCState(e instanceof NetworkError ? 'offline' : e instanceof ApiError && e.status === 429 ? 'rateLimited' : 'error');
    }
  }, [api]);
  const from = custom?.from, to = custom?.to;
  useEffect(() => {
    if (!active || period !== 'custom' || !from || !to) return;
    const id = setTimeout(() => { void loadCustom({ from, to }); }, 0);
    return () => clearTimeout(id);
  }, [active, period, from, to, loadCustom]);

  if (period === 'custom') {
    return {
      data: cData, fetchedAt: cData ? cAt : null, state: (cState === 'offline' ? 'offline' : cState === 'error' ? 'error' : 'fresh') as Freshness,
      loading: cState === 'loading', customState: cState,
      reload: async () => { if (from && to) await loadCustom({ from, to }); },
    };
  }
  return { data: c.data, fetchedAt: c.fetchedAt, state: c.state, loading: c.loading, customState: 'idle' as CustomState, reload: c.reload };
}
