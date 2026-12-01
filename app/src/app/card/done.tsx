/** O13d card confirmed: bank-card face with the M13 gold sheen. */
import { Redirect } from 'expo-router';
import { DoneView } from '../../screens/card/CardViews';
import { lastSaved, leaveCard, setLastSaved } from '../../state/card';

export default function CardDone() {
  const s = lastSaved();
  if (!s) return <Redirect href="/settings" />;
  return <DoneView brand={s.brand} last4={s.last4} bank={s.bank} onDone={() => { setLastSaved(null); leaveCard(); }} />;
}
