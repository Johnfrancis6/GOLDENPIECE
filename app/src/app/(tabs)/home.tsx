/** Accueil tab: S2 Home v2 wired to the data layer (cache paint → refresh). */
import { router } from 'expo-router';
import { useApp } from '../../state/app';
import { useData } from '../../state/data';
import { useT, type StringKey } from '../../i18n';
import { countryByIso } from '../../lib/countries';
import { HomeScreen, type HomeDest } from '../../screens/home/HomeScreen';
import { useTabScrollRef } from '../../ui/TabBar';
import { openAlert } from '../../screens/alerts/nav';
import { useAskPushInContext } from '../../state/push';
import type { AlertItem, AlertKind } from '../../lib/alerts';

export default function HomeTab() {
  const { st, amountsHidden, toggleAmounts } = useApp();
  const d = useData();
  const t = useT();
  const ref = useTabScrollRef('home');
  useAskPushInContext((d.home?.alerts.open_count ?? 0) > 0); // S1 O12: first alert
  const persona = st.persona ? t(`persona.${st.persona}.name` as StringKey) : null;
  const firstName = d.boot?.profile.first_name ?? persona;
  const tz = d.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const open = (dest: HomeDest, title: string, id?: string) => {
    // built in B7.1: link flow, account detail, all operations; B7.5: budgets, sort; the rest stays a placeholder
    if (dest === 'addAccount') return router.push('/account/link');
    if (dest === 'account' && id) return router.push({ pathname: '/account/[id]', params: { id } });
    if (dest === 'operations') return router.push({ pathname: '/account/[id]', params: { id: 'all' } });
    // B7.5: quick actions Budgets → S5 D3, Classer → A2 filtered on the uncategorised
    if (dest === 'budgets') return router.navigate({ pathname: '/spending', params: { section: 'budgets' } });
    if (dest === 'sort') return router.push({ pathname: '/account/[id]', params: { id: 'all', filter: 'uncategorised' } });
    // B8.5: S6 — one alert opens it (B13 / B14 / budget / concentration), several open L1
    if (dest === 'alerts') return router.push('/alerts');
    // B8.7: S7 Settings
    if (dest === 'settings') return router.push('/settings');
    if (dest === 'alert' && id) {
      const top = d.home?.alerts.top;
      if (top && top.id === id) return openAlert({ id, kind: top.kind as AlertKind, band: top.band as AlertItem['band'], score: null, status: top.status });
      return router.push({ pathname: '/alert/[id]', params: { id } });
    }
    router.push({ pathname: '/soon', params: { title, dest } });
  };
  return (
    <HomeScreen home={d.home} recent={d.recent} loading={d.loading} state={d.state} fetchedAt={d.fetchedAt} now={d.now} txSynced={d.txSynced}
      firstName={firstName} demo={st.mode === 'demo'} hidden={amountsHidden} tz={tz}
      onEye={() => void toggleAmounts()} onRetry={() => void d.refresh()} onOpen={open} scrollRef={ref}
      onOpenTx={(id) => router.push({ pathname: '/tx/[id]', params: { id } })} />
  );
}
