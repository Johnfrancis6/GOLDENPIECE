/** Dépenses tab: S5 Aperçu + Flux (B7.3) + Budgets (B7.5) on the local cache. */
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/app';
import { useData } from '../../state/data';
import { useSpendingData } from '../../state/spending';
import { useT } from '../../i18n';
import { countryByIso } from '../../lib/countries';
import { SpendingScreen } from '../../screens/spending/SpendingScreen';
import { useTabScrollRef } from '../../ui/TabBar';

export default function SpendingTab() {
  const { api, st, amountsHidden, toggleAmounts } = useApp();
  const d = useData();
  const t = useT();
  const ref = useTabScrollRef('spending');
  const [pulling, setPulling] = useState(false);
  const tz = d.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const s = useSpendingData(tz, t.lang);
  // Home quick action "Budgets" (S2) and the Settings row open the D3 section directly
  const { section } = useLocalSearchParams<{ section?: string }>();
  useEffect(() => {
    if (section === 'budgets' || section === 'overview' || section === 'flows') {
      s.setSection(section);
      router.setParams({ section: undefined });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);
  const onPull = async () => {
    setPulling(true);
    try {
      await api.fn('provider-sync', {}, 30_000).catch(() => {});
      await d.refresh();
    } finally {
      setPulling(false);
    }
  };
  return (
    <SpendingScreen spending={s.spending} loading={s.loading || (d.loading && !s.spending)} months={s.months} month={s.month} onMonth={s.setMonth}
      section={s.section} onSection={s.setSection} tree={s.tree} rulesCount={s.rulesCount}
      currency={d.boot?.profile.ref_currency ?? d.home?.ref_currency ?? 'XOF'} hidden={amountsHidden} tz={tz} now={d.now}
      state={d.state} fetchedAt={d.fetchedAt} scrollRef={ref} onPull={() => void onPull()} pulling={pulling}
      onEye={() => void toggleAmounts()} onRetry={() => void d.refresh()}
      onSort={() => router.push({ pathname: '/account/[id]', params: { id: 'all', filter: 'uncategorised' } })}
      onRules={() => router.push('/categories')}
      budgets={s.budgets} budgetPending={s.budgetPending}
      onCreateBudget={() => router.push({ pathname: '/budget/[id]', params: { id: 'new' } })}
      onOpenBudget={(id) => router.push({ pathname: '/budget/[id]', params: { id } })}
      onAddIncome={() => router.push({ pathname: '/soon', params: { title: t('S5.addIncome'), dest: 'income' } })} />
  );
}
