/** /settings: S7 (B8.7) — entry from the Home profile circle. */
import { router } from 'expo-router';
import { Share } from 'react-native';
import { useApp, APP_VERSION } from '../../state/app';
import { useSettingsData } from '../../state/settings';
import { useSensitiveGate } from '../../state/gate';
import { openChannelSettings } from '../../state/push';
import { useSharedData } from '../../state/data';
import { countryByIso } from '../../lib/countries';
import { unlockChoiceOf, unlockMethodFor, unlockOptions, questionnaireDone } from '../../lib/settings';
import { SettingsScreen, type ConsentRow } from '../../screens/settings/SettingsScreen';
import { useT } from '../../i18n';
import { useToast } from '../../ui';

export default function SettingsRoute() {
  const app = useApp();
  const { st, patch, reset } = app;
  const d = useSharedData();
  const { view, actions } = useSettingsData();
  const gate = useSensitiveGate();
  const t = useT();
  const toast = useToast();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const soon = (title: string) => router.push({ pathname: '/soon', params: { title } });
  const level = st.security?.level ?? 'none';
  const boot = d?.boot;
  const consents: ConsentRow[] = (['service', 'ai_categorisation', 'crash_reports'] as const).map((kind) => {
    const c = boot?.consents_current.find((x) => x.kind === kind);
    const fallback = kind === 'service' ? true : kind === 'ai_categorisation' ? !!st.consents?.ai : !!st.consents?.crash;
    return { kind, granted: c?.granted ?? fallback, version: c?.text_version ?? '0.1', at: c?.at ?? null };
  });
  return (
    <>
      <SettingsScreen
        v={{
          demo: st.mode === 'demo', persona: st.persona, email: st.email, createdAt: view.createdAt,
          tz: view.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar', lang: app.lang,
          currency: view.currency, theme: st.theme ?? 'system', dataSaver: view.dataSaver,
          unlock: unlockChoiceOf(st.security?.plan.unlock), unlockOptions: unlockOptions(level), hasPin: !!st.pin,
          lockDelayS: view.lockDelayS, devicesCount: view.devicesCount, notif: view.notif, muted: view.muted,
          showAmounts: view.showAmounts, thresholdPct: view.thresholdPct, questionnaire: questionnaireDone(boot?.questionnaire),
          card: boot?.card ?? null,
          consents, version: APP_VERSION,
        }}
        a={{
          onBack: back,
          confirm: gate.confirm,
          onLang: (l) => void actions.setLang(l),
          onCurrency: (c) => void actions.setCurrency(c),
          onTheme: (c) => void patch({ theme: c }),
          onDataSaver: (v) => void actions.setDataSaver(v),
          onUnlock: (c) => {
            if (!st.security) return;
            if (c === 'pin' && !st.pin) { toast.show({ text: t('S7.unlock.needPin') }); return; }
            const unlock = unlockMethodFor(c, level);
            // sensitive actions never get weaker than the unlock (weak face unlock keeps the secret)
            const sensitive = unlock === 'biometric_weak' ? st.security.plan.sensitive : unlock;
            void patch({ security: { ...st.security, plan: { ...st.security.plan, unlock, sensitive } }, deviceRegistered: false });
          },
          onLockDelay: (s) => void actions.setLockDelay(s),
          onPin: () => router.push('/settings/pin'),
          onDevices: () => router.push('/settings/devices'),
          onNotif: (ch, v) => void actions.setNotif(ch, v),
          onMuted: (ch) => void openChannelSettings(ch),
          onShowAmounts: (v) => void actions.setShowAmounts(v),
          onRules: () => router.push('/categories'),
          onBudgets: () => router.navigate({ pathname: '/spending', params: { section: 'budgets' } }),
          onThreshold: actions.setThreshold,
          onQuestionnaire: () => router.push('/questionnaire'),
          onCard: () => router.push('/card'),
          onHistory: () => router.push('/alerts/history'),
          onConsent: actions.setConsent,
          onTour: () => router.push('/tour'),
          onInstall: () => soon(t('S7.install')),
          onSignOutAll: actions.signOutOthers,
          onSignOut: () => void reset(),
          onExport: async () => {
            const x = await actions.exportData();
            const url = x.url;
            return { r: x.r, share: url ? () => { void Share.share({ message: url, url }).catch(() => {}); } : undefined };
          },
          onDelete: async () => {
            const r = await actions.deleteAccount(t('S7.delete.word'));
            if (r === 'ok') { toast.show({ kind: 'success', text: t('S7.delete.done') }); await reset(); }
            return r;
          },
          onCreateAccount: () => void reset(),
          onDemoReset: actions.demoReset,
        }}
      />
      {gate.node}
    </>
  );
}
