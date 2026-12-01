/** /alerts: S6 L1 open alerts (B8.5). */
import { useState } from 'react';
import { router } from 'expo-router';
import { useApp } from '../../state/app';
import { useSharedData } from '../../state/data';
import { useAlertList, usePendingAnswers } from '../../state/alerts';
import { countryByIso } from '../../lib/countries';
import { AlertsList } from '../../screens/alerts/AlertsScreen';
import { openAlert } from '../../screens/alerts/nav';
import { useAskPushInContext } from '../../state/push';

export default function AlertsRoute() {
  const { st, amountsHidden } = useApp();
  const d = useSharedData();
  const l = useAlertList('open');
  const pending = usePendingAnswers();
  useAskPushInContext((l.items?.length ?? 0) > 0); // S1 O12: first alert
  const tz = d?.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const lr = d?.home?.learning;
  const [opened] = useState(() => Date.now());
  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  return (
    <AlertsList items={l.items} loading={l.loading} state={l.state} learning={lr && !lr.active ? { days: lr.days, ops: lr.ops } : null}
      hidden={amountsHidden} tz={tz} now={new Date(d?.now ?? opened)} pending={pending}
      onBack={back} onOpen={openAlert} onHistory={() => router.push('/alerts/history')} onRetry={() => void l.reload()} />
  );
}
