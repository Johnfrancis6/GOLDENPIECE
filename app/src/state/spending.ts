/** S5 data (B7.3): the month's spending computed on the local cache, re-read after syncs and local changes. */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useSharedData } from './data';
import { availableMonths, loadSpending, ymKey, ymOf, type Spending, type Ym } from '../lib/spending';
import { Tree, type Rule, type UserCat } from '../lib/categories';
import type { Lang } from '../lib/format';
import { buildBudgets, type BudgetDef } from '../lib/budgets';

// remembered for the session (S5 §1: pills and month are kept while the app runs)
let lastSection: 'overview' | 'flows' | 'budgets' = 'overview';
let lastMonth: string | null = null;

export function useSpendingData(tz: string, lang: Lang) {
  const d = useSharedData();
  const engine = d?.engine ?? null;
  const sub = useCallback((f: () => void) => (engine ? engine.onLocal(f) : () => {}), [engine]);
  const localV = useSyncExternalStore(sub, () => engine?.localVersion ?? 0);
  const [section, setSectionState] = useState(lastSection);
  const [month, setMonthState] = useState<Ym>(() => (lastMonth ? { y: +lastMonth.slice(0, 4), mo: +lastMonth.slice(5) } : ymOf(new Date(), tz)));
  const [months, setMonths] = useState<Ym[]>([month]);
  const [spending, setSpending] = useState<Spending | null>(null);
  const [users, setUsers] = useState<UserCat[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [defs, setDefs] = useState<BudgetDef[] | null>(null);
  const [loaded, setLoaded] = useState(false);
  const key = ymKey(month);
  useEffect(() => {
    if (!engine) return;
    let live = true;
    const now = new Date();
    void (async () => {
      const [u, r, b] = await Promise.all([engine.categories.users(), engine.categories.rules(), engine.budgets.list()]);
      const tree = new Tree(lang, u);
      const [s, ms] = await Promise.all([loadSpending(engine.local, month, tz, now, tree), availableMonths(engine.local, tz, now)]);
      if (!live) return;
      setUsers(u); setRules(r); setDefs(b); setSpending(s); setMonths(ms); setLoaded(true);
    })().catch(() => { if (live) setLoaded(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, key, tz, lang, localV, d?.txVersion]);
  const setSection = (s: typeof lastSection) => { lastSection = s; setSectionState(s); };
  const setMonth = (m: Ym) => { lastMonth = ymKey(m); setMonthState(m); };
  const cur = spending && spending.month === key ? spending : null;
  return {
    spending: cur,
    budgets: defs ? buildBudgets(defs, cur) : null,
    budgetPending: new Set((defs ?? []).filter((x) => x.pending).map((x) => x.id)),
    loading: !!engine && (!loaded || !d?.txSynced) && !spending,
    months, month, setMonth, section, setSection, tree: new Tree(lang, users), rulesCount: rules.length,
  };
}
