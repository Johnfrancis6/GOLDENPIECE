/**
 * Sensitive-action gate (B13 §3, CHALLENGES S2-6 prototype: local gate).
 * `confirm()` asks the system prompt when the plan confirms sensitive actions
 * with the phone (strong biometric / device code), else the app PIN in a C9
 * sheet (C3 dots + C4 keypad, the O18 failure rules through `checkPin`).
 * Demo mode and the web preview pass without a prompt (no secret there).
 */
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { useApp } from './app';
import { useT } from '../i18n';
import { Keypad, PinDots, PinMessage, Sheet, useToast } from '../ui';
import { PIN_LENGTH } from '../lib/security';
import { formatCountdown } from '../lib/format';
import { systemAuthenticate } from '../lib/platform/device';

export type GateKind = 'none' | 'system' | 'pin';

export function useSensitiveGate(): { kind: GateKind; confirm: () => Promise<boolean>; node: ReactNode } {
  const { st, checkPin, relogin } = useApp();
  const t = useT();
  const toast = useToast();
  const plan = st.security?.plan;
  const kind: GateKind = st.mode !== 'account' || !plan || Platform.OS === 'web' ? 'none'
    : plan.sensitive === 'app_pin' ? 'pin' : 'system';
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const done = useCallback((ok: boolean) => {
    setOpen(false); setPin(''); setErr(null);
    resolver.current?.(ok);
    resolver.current = null;
  }, []);

  const confirm = useCallback(async (): Promise<boolean> => {
    if (kind === 'none') return true;
    if (kind === 'system') {
      return systemAuthenticate(t('B13.prompt'), t.lang === 'en' ? 'Cancel' : 'Annuler', false).catch(() => false);
    }
    return new Promise<boolean>((resolve) => { resolver.current = resolve; setOpen(true); });
  }, [kind, t]);

  const digit = (d: string) => {
    if (pin.length >= PIN_LENGTH) return;
    const n = pin + d;
    setPin(n); setErr(null);
    if (n.length < PIN_LENGTH) return;
    setTimeout(() => {
      const v = checkPin(n);
      if (v.ok) { done(true); return; }
      if (v.relogin) { done(false); toast.show({ text: t('pin.relogin') }); void relogin('pin'); return; }
      setShake((s) => s + 1);
      setErr(v.waitS ? t('pin.locked', { t: formatCountdown(v.waitS) }) : t('pin.wrong', { n: v.left }));
      setTimeout(() => setPin(''), 600);
    }, 120);
  };

  const node = kind === 'pin' ? (
    <Sheet open={open} size="tall" title={t('B13.pinTitle')} onClose={() => done(false)}>
      <View style={{ alignItems: 'center', paddingTop: 16, gap: 16 }}>
        <PinDots length={pin.length} error={!!err} shakeKey={shake} />
        <PinMessage text={err} kind="error" />
      </View>
      <View style={{ marginTop: 16, paddingBottom: 16 }}>
        <Keypad variant="pin" onDigit={digit} onDelete={() => setPin((s) => s.slice(0, -1))} onClear={() => setPin('')} />
      </View>
    </Sheet>
  ) : null;
  return { kind, confirm, node };
}
