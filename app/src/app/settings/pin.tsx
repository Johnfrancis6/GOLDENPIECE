/** S7 "Code de l'app" (B8.8): create or change the app PIN (C3 dots + C4 keypad), new code then confirm.
 * The current code (or the phone's unlock) is asked before this page by the S7 sensitive-action gate. */
import { useState } from 'react';
import { router } from 'expo-router';
import { useApp } from '../../state/app';
import { useT } from '../../i18n';
import { PinDots, PinMessage, useToast } from '../../ui';
import { isTrivialPin, PIN_LENGTH } from '../../lib/security';
import { CodeFrame } from '../../screens/frames';

export default function SettingsPin() {
  const { st, setPin } = useApp();
  const t = useT();
  const toast = useToast();
  const [first, setFirst] = useState<string | null>(null);
  const [pin, setPinText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));
  const fail = (msg: string, restart: boolean) => {
    setErr(msg); setShake((n) => n + 1);
    setTimeout(() => { setPinText(''); if (restart) setFirst(null); }, 1800);
  };
  const complete = async (p: string) => {
    if (!first) {
      if (isTrivialPin(p)) return fail(t('O11.trivial'), false);
      setFirst(p); setPinText(''); return;
    }
    if (p !== first) return fail(t('O11.mismatch'), true);
    setBusy(true);
    await setPin(p, true);
    toast.show({ kind: 'success', text: t('S7.pin.done') });
    back();
  };
  const digit = (d: string) => {
    if (busy || pin.length >= PIN_LENGTH) return;
    const n = pin + d;
    setPinText(n); setErr(null);
    if (n.length === PIN_LENGTH) setTimeout(() => void complete(n), 120);
  };
  return (
    <CodeFrame title={first ? t('O11.confirm') : st.pin ? t('S7.pin.new') : t('O11.title')} sub={first ? undefined : t('O11.sub')}
      onBack={first ? () => { setFirst(null); setPinText(''); setErr(null); } : back}
      entry={<PinDots length={pin.length} error={!!err} shakeKey={shake} />}
      message={<PinMessage text={err} />}
      keypad={{ variant: 'pin', onDigit: digit, onDelete: () => setPinText((s) => s.slice(0, -1)), onClear: () => setPinText(''), disabled: busy }} />
  );
}
