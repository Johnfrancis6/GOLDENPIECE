/** A2 route: /account/<id> (one account) or /account/all (every account). */
import { router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/app';
import { useSharedData } from '../../state/data';
import { useT } from '../../i18n';
import { countryByIso } from '../../lib/countries';
import { NONE } from '../../lib/txlist';
import { AccountDetail } from '../../screens/accounts/AccountDetail';

export default function AccountRoute() {
  const { id, filter } = useLocalSearchParams<{ id: string; filter?: string }>();
  const { st, amountsHidden } = useApp();
  const d = useSharedData();
  const t = useT();
  const tz = d?.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const account = id === 'all' ? null : d?.home?.accounts.find((a) => a.id === id) ?? null;
  const title = id === 'all' ? t('acc.allOps') : account?.display_name ?? '';
  const back = () => (router.canGoBack() ? router.back() : router.replace('/accounts'));
  return (
    <AccountDetail key={`${id}:${filter ?? ""}`} accountId={id === 'all' ? null : id} account={account} title={title} hidden={amountsHidden} tz={tz} engine={d?.engine ?? null}
      initial={filter === 'uncategorised' ? { categories: [NONE] } : undefined}
      txVersion={d?.txVersion ?? 0} txSynced={d?.txSynced ?? false} onBack={back}
      onOpenTx={(tx) => router.push({ pathname: '/tx/[id]', params: { id: tx } })} />
  );
}
