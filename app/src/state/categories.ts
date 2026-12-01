/** Categories editor data (B22): tree, rules, month stats from the local store; re-read after any local change. */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useApp } from './app';
import { useSharedData } from './data';
import { useT } from '../i18n';
import { countryByIso } from '../lib/countries';
import { Tree, type Rule, type UserCat } from '../lib/categories';
import type { MonthStat } from '../lib/catstore';
import { monthRange } from '../lib/txlist';
import type { CatData } from '../screens/categories/Categories';

export function useCategoryData() {
  const { st } = useApp();
  const d = useSharedData();
  const t = useT();
  const engine = d?.engine ?? null;
  const store = engine?.categories ?? null;
  const tz = d?.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const sub = useCallback((f: () => void) => (engine ? engine.onLocal(f) : () => {}), [engine]);
  const localV = useSyncExternalStore(sub, () => engine?.localVersion ?? 0);
  const [users, setUsers] = useState<UserCat[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [stats, setStats] = useState<Map<string, MonthStat>>(new Map());
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!store) return;
    let live = true;
    const [from, to] = monthRange(new Date(), tz);
    void Promise.all([store.users(), store.rules(), store.monthStats(from, to)]).then(([u, r, s]) => {
      if (!live) return;
      setUsers(u); setRules(r); setStats(s); setLoaded(true);
    });
    return () => { live = false; };
  }, [store, tz, localV, d?.txVersion]);
  const data: CatData = { tree: new Tree(t.lang, users), rules, stats, currency: d?.boot?.profile.ref_currency ?? 'XOF', loaded: loaded || !store };
  return { data, store };
}
