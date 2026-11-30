/**
 * P6 data (B8.2): `api.get_asset(id, range)` through the payload cache (one
 * cached copy per instrument and range, etag → `not_modified`). The cached
 * copy shows at once, then the fetch; range changes keep the old chart until
 * the new one arrives (G1 morph / G6 cross-fade).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from './app';
import { useSharedData } from './data';
import { NetworkError } from '../lib/sync';
import type { Asset, Range } from '../lib/asset';
import type { Freshness } from '../lib/home';

export function useAsset(id: string, range: Range) {
  const { api } = useApp();
  const d = useSharedData();
  const engine = d?.engine ?? null;
  const [data, setData] = useState<Asset | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [state, setState] = useState<Freshness>('fresh');
  const [loaded, setLoaded] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const n = ++seq.current;
    const params = { p_instrument_id: id, p_range: range };
    const live = () => n === seq.current;
    try {
      if (engine) {
        const c = await engine.cached<Asset>('get_asset', params).catch(() => null);
        if (c && live()) { setData(c.data); setFetchedAt(c.fetched_at); }
        const r = await engine.refresh<Asset>('get_asset', params);
        if (live()) { setData(r.data); setFetchedAt(r.fetched_at); }
      } else {
        const r = await api.rpc<{ data: Asset }>('get_asset', { ...params, p_etag: null });
        if (live()) { setData(r.data); setFetchedAt(Date.now()); }
      }
      if (live()) setState('fresh');
    } catch (e) {
      if (live()) setState(e instanceof NetworkError ? 'offline' : 'error');
    } finally {
      if (live()) setLoaded(true);
    }
  }, [api, engine, id, range]);

  const ready = !!d;
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [ready, load]);

  return { data, fetchedAt, state, loading: !loaded && !data, reload: load };
}
