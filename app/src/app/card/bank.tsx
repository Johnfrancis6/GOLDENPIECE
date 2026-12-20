/** O13f "De quelle banque est cette carte ?" (B21 card variant) when the BIN is unknown. */
import { Redirect } from 'expo-router';
import { BankView } from '../../screens/card/CardViews';
import { useT } from '../../i18n';
import { lastSaved, leaveCard, useSetCardBank } from '../../state/card';

export default function CardBank() {
  const t = useT();
  const s = lastSaved();
  const { pick, busy, error } = useSetCardBank();
  if (!s) return <Redirect href="/settings" />;
  return (
    <BankView last4={s.last4} banks={s.banks_for_country} busy={busy}
      error={error === 'offline' ? t('S7.offline') : error ? t('S7.error') : null}
      onPick={(b) => void pick(b)} onBack={() => leaveCard()} />
  );
}
