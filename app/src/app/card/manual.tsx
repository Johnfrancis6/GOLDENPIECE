/** O13e manual entry (C2 card number, Luhn). Always available; the fallback for denied camera / timeout. */
import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { ManualView } from '../../screens/card/CardViews';
import { useT } from '../../i18n';
import { clearPan, heldPan, holdPan, leaveCard, useSaveCard } from '../../state/card';

export default function CardManual() {
  usePreventScreenCapture();
  const t = useT();
  const q = useLocalSearchParams<{ denied?: string; prefill?: string }>();
  const { save, busy, error } = useSaveCard();
  // "Corriger" from O13c hands the read number over once; it is cleared when the page is left
  const [initial] = useState(() => (q.prefill === '1' ? heldPan() ?? '' : ''));
  useEffect(() => () => clearPan(), []);
  return (
    <ManualView initial={initial} denied={q.denied === 'never' ? 'never' : q.denied === 'once' ? 'once' : null}
      busy={busy} serverError={error === 'offline' ? t('S7.offline') : error ? t('S7.error') : null}
      onSubmit={(d) => { holdPan(d, 'manual'); void save(); }}
      onBack={() => leaveCard()}
      onSettings={() => void Linking.openSettings()} />
  );
}
