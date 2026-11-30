/** Comptes tab: S3 A1 wired to the data layer (same cache paint → refresh as Home). */
import { useState } from 'react';
import { router } from 'expo-router';
import { useApp } from '../../state/app';
import { useData } from '../../state/data';
import { countryByIso } from '../../lib/countries';
import { AccountsScreen } from '../../screens/accounts/AccountsScreen';
import { useTabScrollRef } from '../../ui/TabBar';

export default function AccountsTab() {
  const { api, st, amountsHidden, toggleAmounts } = useApp();
  const [pulling, setPulling] = useState(false);
  const d = useData();
  const ref = useTabScrollRef('accounts');
  // pull: the simulated provider fetches new entries (API.md §2.3), then rows come by sync_transactions
  const onPull = async () => {
    setPulling(true);
    try {
      await api.fn('provider-sync', {}, 30_000).catch(() => {});
      await d.refresh();
    } finally {
      setPulling(false);
    }
  };
  const tz = d.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  return (
    <AccountsScreen home={d.home} loading={d.loading} state={d.state} fetchedAt={d.fetchedAt} now={d.now}
      demo={st.mode === 'demo'} hidden={amountsHidden} tz={tz} scrollRef={ref}
      onPull={() => void onPull()} pulling={pulling}
      onEye={() => void toggleAmounts()} onRetry={() => void d.refresh()}
      onOpenAccount={(id) => router.push({ pathname: '/account/[id]', params: { id } })}
      onAllOps={() => router.push({ pathname: '/account/[id]', params: { id: 'all' } })}
      onLink={() => router.push('/account/link')} />
  );
}
