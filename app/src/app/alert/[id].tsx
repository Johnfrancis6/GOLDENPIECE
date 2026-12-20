/**
 * /alert/<id>: L2 B13 "C'est bien vous ?" or L3 B14 "Votre banque a été
 * prévenue" (B8.5), chosen from the alert; budget / concentration alerts go
 * to their own screen. Opens without unlock; Oui / Non ask the sensitive-
 * action gate, then the answer goes through the outbox (≤ 1 s wait):
 * Oui → toast + back; Non → B14 replaces B13. Offline → queued toast.
 * B14 polls every 30 s while open (Realtime first). "Pourquoi ?" → B15.
 */
import { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/app';
import { useSharedData } from '../../state/data';
import { useAlertDetail, useAnswer, usePendingAnswers } from '../../state/alerts';
import { useSensitiveGate } from '../../state/gate';
import { errorText, useT } from '../../i18n';
import { EmptyState, FailedState, SkeletonRow, TopBar, useToast } from '../../ui';
import { useTheme } from '../../theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { countryByIso } from '../../lib/countries';
import { detailScreen, targetOf } from '../../lib/alerts';
import { deviceId } from '../../lib/platform/device';
import { BankNotified, IsItYou } from '../../screens/alerts/AlertDetail';
import { WhySheet } from '../../screens/alerts/WhySheet';

export default function AlertRoute() {
  const { id, answer: pre, call } = useLocalSearchParams<{ id: string; answer?: 'me' | 'not_me'; call?: string }>();
  const preselect = pre === 'me' || pre === 'not_me' ? pre : null;
  const { st, amountsHidden } = useApp();
  const d = useSharedData();
  const t = useT();
  const toast = useToast();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const tz = d?.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const [bank, setBank] = useState(false);
  const det = useAlertDetail(id, true);
  const pending = usePendingAnswers();
  const answer = useAnswer();
  const gate = useSensitiveGate();
  const [busy, setBusy] = useState<'me' | 'not_me' | null>(null);
  const [why, setWhy] = useState(false);
  const [dev, setDev] = useState<string | null>(null);
  useEffect(() => { void deviceId().then(setDev).catch(() => {}); }, []);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const a = det.data;

  // budget / concentration alerts open their own screen
  useEffect(() => {
    if (!a) return;
    const k = targetOf(a).kind;
    if (k === 'budget') router.replace({ pathname: '/spending', params: { section: 'budgets' } });
    if (k === 'concentration') router.replace({ pathname: '/placements', params: { section: 'risk' } });
  }, [a]);

  const offline = det.state === 'offline';
  const respond = async (ans: 'me' | 'not_me') => {
    if (busy) return;
    const ok = await gate.confirm();
    if (!ok) return; // cancelled / failed: nothing sent (B13 §3)
    setBusy(ans);
    const r = await answer(id, ans).catch(() => null);
    setBusy(null);
    if (r === 'queued' || r === null) {
      toast.show({ kind: 'queued', text: t('B13.queued') });
      if (ans === 'me') back();
      else { det.setData((x) => (x ? { ...x, status: 'escalated' } : x)); setBank(true); }
      return;
    }
    if (r.kind === 'rejected') { toast.show({ kind: 'conflict', text: errorText(t.lang, r.reason) }); void det.reload(); return; }
    if (ans === 'me') { toast.show({ kind: 'success', text: t('B13.thanks') }); back(); return; }
    det.setData((x) => (x ? { ...x, status: x.status === 'awaiting_user' ? 'escalated' : x.status } : x));
    setBank(true);
    void det.reload();
  };

  // design N §5: Oui / Non from the notification → B13 with that answer pre-selected and one
  // confirm step (the gate prompt), started once the alert is loaded and still unanswered.
  const autoDone = useRef(false);
  useEffect(() => {
    if (!a || autoDone.current || !preselect) return;
    autoDone.current = true;
    if (detailScreen(a) === 'b13' && a.status === 'awaiting_user' && !a.answered && !pending.has(a.id)) setTimeout(() => void respond(preselect), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a, preselect]);
  // "Appeler ma banque" from the notification: dial when the bank has a phone (B14 shows otherwise)
  const callDone = useRef(false);
  useEffect(() => {
    if (!a || callDone.current || call !== '1') return;
    callDone.current = true;
    if (a.bank?.phone) void Linking.openURL(`tel:${a.bank.phone}`).catch(() => {});
  }, [a, call]);

  if (!a) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
        <TopBar onBack={back} />
        {det.loading ? <View style={{ padding: 20, gap: 12 }}><SkeletonRow /><SkeletonRow /><SkeletonRow /></View>
          : det.state === 'missing' ? <EmptyState illustration="shield" title={t('B13.missing.title')} text={t('B13.missing.text')} />
          : <FailedState what={t('B13.failed')} onRetry={() => void det.reload()} />}
      </View>
    );
  }
  const screen = bank ? 'b14' : detailScreen(a);
  if (!screen) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  return (
    <>
      {screen === 'b13' ? (
        <IsItYou a={a} hidden={amountsHidden} tz={tz} deviceId={dev} pending={pending.has(a.id)} busy={busy} gate={gate.kind} offline={offline} preselect={preselect}
          onBack={back} onYes={() => void respond('me')} onNo={() => void respond('not_me')} onWhy={() => setWhy(true)} />
      ) : (
        <BankNotified a={a} hidden={amountsHidden} tz={tz} offline={offline} fetchedAt={det.fetchedAt}
          onBack={back} onWhy={() => setWhy(true)}
          onCall={() => { if (a.bank?.phone) void Linking.openURL(`tel:${a.bank.phone}`).catch(() => {}); }} />
      )}
      <WhySheet a={a} open={why} onClose={() => setWhy(false)} />
      {gate.node}
    </>
  );
}
