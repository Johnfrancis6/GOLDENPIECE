/** /budget/<id | new>: B18 budget form (B7.5) on the local budgets, saved through the outbox. */
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/app';
import { useData } from '../../state/data';
import { useT } from '../../i18n';
import { useToast } from '../../ui';
import { countryByIso } from '../../lib/countries';
import { budgetableRoots, type BudgetDef } from '../../lib/budgets';
import { Tree } from '../../lib/categories';
import { loadSpending, monthName, ymOf } from '../../lib/spending';
import { BudgetForm } from '../../screens/spending/BudgetForm';
import { askPushNow } from '../../state/push';

export default function BudgetRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const app = useApp();
  const { st, amountsHidden } = app;
  const d = useData();
  const t = useT();
  const toast = useToast();
  const engine = d.engine;
  const tz = d.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const currency = d.boot?.profile.ref_currency ?? d.home?.ref_currency ?? 'XOF';
  const [data, setData] = useState<{ defs: BudgetDef[]; tree: Tree; spent: Map<string, number> } | null>(null);
  useEffect(() => {
    if (!engine) return;
    let live = true;
    void (async () => {
      const [defs, users] = await Promise.all([engine.budgets.list(), engine.categories.users()]);
      const tree = new Tree(t.lang, users);
      const s = await loadSpending(engine.local, ymOf(new Date(), tz), tz, new Date(), tree);
      if (live) setData({ defs, tree, spent: new Map(s.by_category.map((x) => [x.category_id, x.spent])) });
    })();
    return () => { live = false; };
  }, [engine, tz, t.lang]);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/spending'));
  if (!data || !engine) return null;
  const cur = id === 'new' ? null : data.defs.find((b) => b.id === id) ?? null;
  const offline = d.state === 'offline';
  const done = (key: 'BF.saved' | 'BF.deleted') => {
    toast.show(offline ? { kind: 'queued', text: t('BF.queued') } : { text: t(key) });
    back();
  };
  return (
    <BudgetForm mode={cur ? 'edit' : 'new'} tree={data.tree} options={budgetableRoots(data.tree, data.defs, cur?.category_id)}
      initialCategory={cur?.category_id ?? null} initialAmount={cur?.amount ?? null} spentNow={data.spent}
      monthLabel={monthName(ymOf(new Date(), tz), t.lang)} currency={currency} hidden={amountsHidden}
      onClose={back}
      onSave={(category_id, amount) => {
        void engine.budgets.upsert({ id: cur?.id, category_id, amount, row_version: cur?.row_version })
          .then(() => { void engine.replay().catch(() => {}); done('BF.saved'); if (!cur) askPushNow(app); });
      }}
      onDelete={cur ? () => {
        void engine.budgets.remove(cur.id).then(() => { void engine.replay().catch(() => {}); done('BF.deleted'); });
      } : undefined} />
  );
}
