/**
 * Dev gallery for S7 + B23 (B8.7) at 360 × 800, fictitious profile / devices.
 * Query: s=settings|devices  v=account|demo|muted|amounts|weak|pin  (+ open=lang|currency|theme|unlock|autolock|amounts|threshold|consents|about|signOutAll|demoReset|export|delete)
 *  devices: v=list|alone|loading|failed  open=<device id> + GalleryFrame overrides.
 */
import { useLocalSearchParams } from 'expo-router';
import { SettingsScreen, type SettingsView } from '../../screens/settings/SettingsScreen';
import { DevicesScreen } from '../../screens/settings/DevicesScreen';
import { useT } from '../../i18n';
import type { Device } from '../../lib/settings';

const noop = () => {};
const ok = async () => 'ok' as const;
const yes = async () => true;
const NOW = new Date(Date.UTC(2026, 11, 1, 9, 30));

const DEVICES: Device[] = [
  { id: 'd1', model: 'Tecno Spark 50', last_active_at: NOW.toISOString(), first_seen_at: '2026-11-23T08:12:00Z', approx_city: 'Dakar', is_current: true },
  { id: 'd2', model: 'Itel A70', last_active_at: '2026-11-30T21:40:00Z', first_seen_at: '2026-11-25T18:02:00Z', approx_city: 'Thiès', is_current: false },
  { id: 'd3', model: 'Samsung Galaxy A15', last_active_at: '2026-11-12T10:05:00Z', first_seen_at: '2026-10-02T09:00:00Z', approx_city: null, is_current: false },
];

export default function SettingsGallery() {
  const q = useLocalSearchParams<{ s?: string; v?: string; open?: string; lang?: string }>();
  const t = useT();
  const v = q.v ?? 'account';
  if (q.s === 'devices') {
    const list = v === 'alone' ? [DEVICES[0]] : v === 'loading' || v === 'failed' ? null : DEVICES;
    return (
      <DevicesScreen devices={list} loading={v === 'loading'} failed={v === 'failed'} tz="Africa/Dakar" lang={t.lang} now={NOW}
        onBack={noop} onRetry={noop} confirm={yes} onRevoke={ok} initialOpen={q.open} />
    );
  }
  const view: SettingsView = {
    demo: v === 'demo', persona: 'dakar_salaried', email: 'awa.kone@exemple.sn', createdAt: '2026-11-23T08:12:00Z',
    tz: 'Africa/Dakar', lang: t.lang, currency: 'XOF', theme: 'system', dataSaver: false,
    unlock: v === 'pin' ? 'pin' : 'biometric', unlockOptions: v === 'pin' ? ['pin'] : v === 'weak' ? ['device', 'pin'] : ['biometric', 'device', 'pin'],
    hasPin: v !== 'account', lockDelayS: 300, devicesCount: 3,
    notif: { security: true, budgets: true, markets: false },
    muted: new Set(v === 'muted' ? ['budgets'] : []), showAmounts: v === 'amounts',
    thresholdPct: 25, questionnaire: 3,
    consents: [
      { kind: 'service', granted: true, version: '0.1', at: '2026-11-23T08:14:00Z' },
      { kind: 'ai_categorisation', granted: true, version: '0.1', at: '2026-11-23T08:14:00Z' },
      { kind: 'crash_reports', granted: false, version: '0.1', at: '2026-11-23T08:14:00Z' },
    ],
    version: '0.1.0',
  };
  const o = q.open;
  const choice = o === 'lang' || o === 'currency' || o === 'theme' || o === 'unlock' || o === 'autolock' ? o : undefined;
  const ask = o === 'signOutAll' || o === 'demoReset' || o === 'export' || o === 'delete' ? o : undefined;
  return (
    <SettingsScreen v={view} initial={{ choice, ask, amounts: o === 'amounts', threshold: o === 'threshold' ? '25' : undefined, consents: o === 'consents', about: o === 'about' }}
      a={{
        onBack: noop, confirm: yes, onLang: noop, onCurrency: noop, onTheme: noop, onDataSaver: noop, onUnlock: noop, onLockDelay: noop,
        onPin: noop, onDevices: noop, onNotif: noop, onMuted: noop, onShowAmounts: noop, onRules: noop, onBudgets: noop, onThreshold: ok,
        onQuestionnaire: noop, onHistory: noop, onConsent: ok, onTour: noop, onInstall: noop, onSignOutAll: ok, onSignOut: noop,
        onExport: async () => ({ r: 'ok' as const, share: noop }), onDelete: ok, onCreateAccount: noop, onDemoReset: ok,
      }} />
  );
}
