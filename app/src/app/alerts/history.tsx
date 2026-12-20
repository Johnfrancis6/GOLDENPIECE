/** /alerts/history: S6 §3 alert history (last 12 months, paged), rows open the alert read-only. */
import { useState } from 'react';
import { router } from 'expo-router';
import { useApp } from '../../state/app';
import { useSharedData } from '../../state/data';
import { useAlertList } from '../../state/alerts';
import { countryByIso } from '../../lib/countries';
import { isScored } from '../../lib/alerts';
import { AlertHistory } from '../../screens/alerts/AlertsScreen';
import { openAlert } from '../../screens/alerts/nav';

export default function AlertHistoryRoute() {
  const { st, amountsHidden } = useApp();
  const d = useSharedData();
  const l = useAlertList('all');
  const tz = d?.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const [opened] = useState(() => Date.now());
  const back = () => (router.canGoBack() ? router.back() : router.replace('/alerts'));
  return (
    <AlertHistory items={l.items} loading={l.loading} state={l.state} hidden={amountsHidden} tz={tz} now={new Date(d?.now ?? opened)}
      hasMore={l.hasMore} onBack={back} onMore={() => void l.loadMore()} onRetry={() => void l.reload()}
      onOpen={(a) => (isScored(a) ? router.push({ pathname: '/alert/[id]', params: { id: a.id } }) : openAlert(a))} />
  );
}
