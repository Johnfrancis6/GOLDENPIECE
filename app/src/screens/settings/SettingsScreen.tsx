/**
 * S7 Settings (B8.7): one scrolling page, profile card + 6 titled B16 groups
 * (Général · Sécurité · Notifications · Mes données · Aide · Compte | Démo).
 * Presentational: the route (`app/settings/index.tsx`) and the gallery pass the
 * view and the actions. Choice rows open C9 radio sheets; switches toggle in
 * place; sensitive actions call `confirm()` (biometric / app PIN) first.
 */
import { useState, type ReactNode } from 'react';
import { ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { useT, type StringKey } from '../../i18n';
import {
  Button, Card, ChoiceList, Dialog, Icon, ListCard, ListRow, Sheet, Switch, Tag, TopBar, Txt,
  institutionColour, initials, useLargeFont, useToast, type IconName,
} from '../../ui';
import { formatDate, type Lang } from '../../lib/format';
import {
  CURRENCIES, LOCK_DELAYS_S, emailInitials, lockDelayValue,
  type Channel, type NotifPrefs, type ThemeChoice, type UnlockChoice,
} from '../../lib/settings';
import { typeThreshold, validThreshold, THRESHOLD_MAX, THRESHOLD_MIN } from '../../lib/risk';
import { ThresholdSheet } from '../placements/Risk';

const SL = T.block.settingsList;
const M = T.layout.screenMargin;
const BADGE_TEXT = T.component.badge.institution.text;

export type ConsentRow = { kind: 'service' | 'ai_categorisation' | 'crash_reports'; granted: boolean; version: string; at?: string | null };

export type SettingsView = {
  demo: boolean;
  persona?: string | null;
  email?: string | null;
  createdAt?: string | null;
  tz: string;
  lang: Lang;
  currency: string;
  theme: ThemeChoice;
  dataSaver: boolean;
  unlock: UnlockChoice;
  unlockOptions: UnlockChoice[];
  hasPin: boolean;
  lockDelayS: number;
  devicesCount: number | null;
  notif: NotifPrefs;
  muted: Set<string>;
  showAmounts: boolean;
  thresholdPct: number | null;
  questionnaire: number;
  /** O13 card (bootstrap.card): "•• 1111" or "Ajouter" */
  card?: { last4: string } | null;
  consents: ConsentRow[];
  version: string;
};

export type Result = 'ok' | 'offline' | 'error';

export type SettingsActions = {
  onBack: () => void;
  /** Sensitive-action gate (biometric / app PIN); true when confirmed. */
  confirm: () => Promise<boolean>;
  onLang: (l: Lang) => void;
  onCurrency: (c: string) => void;
  onTheme: (c: ThemeChoice) => void;
  onDataSaver: (v: boolean) => void;
  onUnlock: (c: UnlockChoice) => void;
  onLockDelay: (s: number) => void;
  onPin: () => void;
  onDevices: () => void;
  onNotif: (ch: Channel, v: boolean) => void;
  onMuted: (ch: Channel) => void;
  onShowAmounts: (v: boolean) => void;
  onRules: () => void;
  onBudgets: () => void;
  onThreshold: (pct: number) => Promise<Result>;
  onQuestionnaire: () => void;
  onCard?: () => void;
  onHistory: () => void;
  onConsent: (kind: ConsentRow['kind'], granted: boolean) => Promise<Result>;
  onTour: () => void;
  onInstall: () => void;
  onSignOutAll: () => Promise<Result>;
  onSignOut: () => void;
  /** C10 confirmed → Edge `account-export`; `share` opens the system share sheet with the signed link. */
  onExport: () => Promise<{ r: Result | 'rate' | 'demo'; share?: () => void }>;
  /** typed C10 confirmed → Edge `account-delete`; on success the route signs this phone out. */
  onDelete: () => Promise<Result | 'rate'>;
  onCreateAccount: () => void;
  onDemoReset: () => Promise<Result>;
};

type Choice = 'lang' | 'currency' | 'theme' | 'unlock' | 'autolock' | null;
type Ask = 'signOutAll' | 'demoReset' | 'signOut' | 'export' | 'delete' | null;

// ── pieces ─────────────────────────────────────────────────────────────────
function Group({ title, children, foot }: { title: string; children: ReactNode; foot?: string }) {
  return (
    <View>
      <Txt spec={SL.groupHeading} accessibilityRole="header" style={{ marginTop: SL.groupHeading.gapAbove, marginBottom: SL.groupHeading.gapBelow }}>{title}</Txt>
      <ListCard insetLeft={SL.row.hairlineInset}>{children}</ListCard>
      {foot ? <Txt v="caption" tone="secondary" style={{ marginTop: 8 }}>{foot}</Txt> : null}
    </View>
  );
}

function Lead({ name }: { name: IconName }) {
  const { c } = useTheme();
  return <Icon name={name} size={SL.row.icon.size} color={c.text.secondary} />;
}

function Value({ text }: { text: string }) {
  return <Txt v="body" tone="secondary" numberOfLines={1}>{text}</Txt>;
}

/** B16 row: icon · name · value + chevron | switch | nothing. */
function Row({ icon, title, value, sub, chevron, on, onPress, color, a11y, disabled }: {
  icon?: IconName; title: string; value?: string; sub?: string; chevron?: boolean; on?: boolean;
  onPress?: () => void; color?: string; a11y?: string; disabled?: boolean;
}) {
  const sw = on !== undefined;
  const label = a11y ?? [title, value, sub].filter(Boolean).join(', ');
  return (
    <ListRow title={title} subtitle={sub} leading={icon ? <Lead name={icon} /> : undefined} value={value ? <Value text={value} /> : undefined}
      chevron={chevron} trailing={sw ? <Switch on={on} /> : undefined} onPress={onPress} titleColor={color} titleWeight={color ? 500 : undefined}
      a11yLabel={sw ? `${label}, ${on ? 'activé' : 'désactivé'}` : label} disabled={disabled} minHeight={SL.row.minHeight} />
  );
}

// ── screen ─────────────────────────────────────────────────────────────────
export function SettingsScreen({ v, a, initial }: { v: SettingsView; a: SettingsActions; initial?: { choice?: Choice; ask?: Ask; amounts?: boolean; threshold?: string; consents?: boolean; about?: boolean } }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const toast = useToast();
  const large = useLargeFont();
  const insets = useSafeAreaInsets();
  const [scrolled, setScrolled] = useState(false);
  const [choice, setChoice] = useState<Choice>(initial?.choice ?? null);
  const [ask, setAsk] = useState<Ask>(initial?.ask ?? null);
  const [amounts, setAmounts] = useState(!!initial?.amounts);
  const [thText, setThText] = useState<string | null>(initial?.threshold ?? null);
  const [thErr, setThErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [consentsOpen, setConsentsOpen] = useState(!!initial?.consents);
  const [about, setAbout] = useState(!!initial?.about);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setScrolled(e.nativeEvent.contentOffset.y > 36);
  const fail = (r: Result) => toast.show({ text: r === 'offline' ? t('S7.offline') : t('S7.error') });
  const unlockLabel = (u: UnlockChoice) => t(`S7.unlock.${u}` as StringKey);
  const themeLabel = (x: ThemeChoice) => t(`S7.theme.${x}` as StringKey);
  const delay = lockDelayValue(v.lockDelayS);
  const destructive = scheme === 'dark' ? T.component.button.destructiveText.dark : c.loss;

  const sensitive = async (then: () => void) => { if (await a.confirm()) then(); };

  const saveThreshold = async () => {
    const n = validThreshold(thText ?? '');
    if (n === null) { setThErr(t('P8.th.range', { a: THRESHOLD_MIN, b: THRESHOLD_MAX })); return; }
    setBusy(true);
    const r = await a.onThreshold(n);
    setBusy(false);
    if (r === 'ok') { setThText(null); setThErr(null); toast.show({ kind: 'success', text: t('P8.th.saved') }); }
    else setThErr(r === 'offline' ? t('P8.th.offline') : t('P8.th.error'));
  };

  const runExport = async () => {
    setAsk(null);
    const { r, share } = await a.onExport();
    if (r === 'ok') toast.show({ kind: 'success', text: t('S7.export.done'), action: share ? { label: t('S7.export.share'), onPress: share } : undefined });
    else if (r === 'rate') toast.show({ text: t('S7.export.rate') });
    else if (r === 'demo') toast.show({ text: t('S7.error') });
    else fail(r);
  };

  const runDelete = async () => {
    setBusy(true);
    const r = await a.onDelete();
    setBusy(false);
    if (r === 'ok') { setAsk(null); return; }
    setAsk(null);
    if (r === 'rate') toast.show({ text: t('S7.export.rate') });
    else fail(r);
  };

  const runAsk = async () => {
    const which = ask;
    setAsk(null);
    if (which === 'signOut') { a.onSignOut(); return; }
    const r = which === 'signOutAll' ? await a.onSignOutAll() : await a.onDemoReset();
    if (r === 'ok') toast.show({ kind: 'success', text: t(which === 'signOutAll' ? 'S7.signoutAll.done' : 'S7.demoReset.done') });
    else fail(r);
  };

  const personaName = v.persona ? t(`persona.${v.persona}.name` as StringKey) : '';
  const profile = v.demo ? (
    <Card style={{ marginTop: 20 }}>
      <View style={{ flexDirection: large ? 'column' : 'row', alignItems: large ? 'flex-start' : 'center', gap: 12 }}>
        <Mono text={initials(personaName || 'Démo')} seed={v.persona ?? 'demo'} />
        <View style={{ flex: large ? undefined : 1, alignSelf: large ? 'stretch' : undefined, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Txt v="body" weight={500}>{t('S7.demo.title')}</Txt>
            <Tag label={t('card.demo')} />
          </View>
          <Txt v="caption" tone="secondary">{t('S7.demo.line', { persona: personaName })}</Txt>
        </View>
      </View>
      <Button label={t('S7.demo.create')} size="small" block onPress={a.onCreateAccount} style={{ marginTop: 16 }} />
    </Card>
  ) : (
    <Card style={{ marginTop: 20 }}>
      <View style={{ flexDirection: large ? 'column' : 'row', alignItems: large ? 'flex-start' : 'center', gap: 12 }}>
        <Mono text={emailInitials(v.email)} seed={v.email ?? 'gp'} />
        <View style={{ flex: large ? undefined : 1, alignSelf: large ? 'stretch' : undefined, minWidth: 0, gap: 2 }}>
          <Txt v="body" weight={500} numberOfLines={large ? undefined : 1}>{v.email ?? ''}</Txt>
          {v.createdAt ? <Txt v="caption" tone="secondary">{t('S7.created', { date: formatDate(new Date(v.createdAt), v.tz, v.lang, true) })}</Txt> : null}
        </View>
      </View>
    </Card>
  );

  const chans: { ch: Channel; icon: IconName }[] = [
    { ch: 'security', icon: 'shield-alert' }, { ch: 'budgets', icon: 'piggy-bank' }, { ch: 'markets', icon: 'trending-up' },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={a.onBack} title={scrolled ? t('S7.title') : undefined} hairline={scrolled} />
      <ScrollView onScroll={onScroll} scrollEventThrottle={64} contentContainerStyle={{ paddingHorizontal: M, paddingBottom: insets.bottom + 48 }}>
        <Txt v="titleScreen" accessibilityRole="header" style={{ marginTop: 4 }}>{t('S7.title')}</Txt>
        {profile}

        <Group title={t('S7.g.general')}>
          <Row icon="globe" title={t('S7.lang')} value={v.lang === 'en' ? 'English' : 'Français'} chevron onPress={() => setChoice('lang')} />
          <Row icon="coins" title={t('S7.currency')} value={v.currency === 'XOF' ? 'F CFA' : v.currency} chevron onPress={() => setChoice('currency')} />
          <Row icon="sun-moon" title={t('S7.theme')} value={themeLabel(v.theme)} chevron onPress={() => setChoice('theme')} />
          <Row icon="gauge" title={t('S7.dataSaver')} on={v.dataSaver} onPress={() => a.onDataSaver(!v.dataSaver)} />
        </Group>

        {!v.demo ? (
          <Group title={t('S7.g.security')}>
            <Row icon="fingerprint" title={t('S7.unlock')} value={unlockLabel(v.unlock)} chevron onPress={() => setChoice('unlock')} />
            <Row icon="timer" title={t('S7.autolock')} value={t('S7.autolock.v', { n: delay / 60 })} chevron onPress={() => setChoice('autolock')} />
            <Row icon="key-round" title={t('S7.pin')} value={v.hasPin ? t('S7.pin.change') : t('S7.pin.create')} chevron onPress={() => void sensitive(a.onPin)} />
            <Row icon="smartphone" title={t('S7.devices')} value={v.devicesCount !== null ? String(v.devicesCount) : undefined} chevron onPress={a.onDevices} />
          </Group>
        ) : null}

        <Group title={t('S7.g.notifications')} foot={t('S7.n.foot')}>
          {chans.map(({ ch, icon }) => (v.muted.has(ch) ? (
            <Row key={ch} icon={icon} title={t(`S7.n.${ch}` as StringKey)} sub={t('S7.n.muted')} chevron onPress={() => a.onMuted(ch)} />
          ) : (
            <Row key={ch} icon={icon} title={t(`S7.n.${ch}` as StringKey)} on={v.notif[ch]} onPress={() => a.onNotif(ch, !v.notif[ch])} />
          )))}
          <Row icon="eye-off" title={t('S7.n.amounts')} on={v.showAmounts}
            onPress={() => (v.showAmounts ? a.onShowAmounts(false) : setAmounts(true))} />
        </Group>

        <Group title={t('S7.g.data')}>
          <Row icon="shapes" title={t('S7.rules')} chevron onPress={a.onRules} />
          <Row icon="wallet" title={t('S7.budgets')} chevron onPress={a.onBudgets} />
          {!v.demo || v.thresholdPct !== null ? (
            <Row icon="chart-pie" title={t('S7.threshold')} value={v.thresholdPct !== null ? `${v.thresholdPct} %` : undefined} chevron
              onPress={() => { setThErr(null); setThText(String(v.thresholdPct ?? 25)); }} />
          ) : null}
          <Row icon="clipboard-list" title={t('S7.questionnaire')} value={`${v.questionnaire}/4`} chevron onPress={a.onQuestionnaire} />
          {a.onCard ? <Row icon="credit-card" title={t('S7.card')} value={v.card ? `•• ${v.card.last4}` : t('S7.card.add')} chevron onPress={a.onCard} /> : null}
          <Row icon="history" title={t('S7.history')} chevron onPress={a.onHistory} />
          <Row icon="file-check" title={t('S7.consents')} chevron onPress={() => setConsentsOpen(true)} />
        </Group>

        <Group title={t('S7.g.help')}>
          <Row icon="play" title={t('S7.tour')} onPress={a.onTour} />
          <Row icon="download" title={t('S7.install')} chevron onPress={a.onInstall} />
          <Row icon="info" title={t('S7.about')} chevron onPress={() => setAbout(true)} />
        </Group>

        {v.demo ? (
          <Group title={t('S7.g.demo')}>
            <Row icon="refresh-cw" title={t('S7.demoReset')} onPress={() => setAsk('demoReset')} />
            <Row icon="log-out" title={t('settings.leaveDemo')} onPress={() => setAsk('signOut')} />
          </Group>
        ) : (
          <Group title={t('S7.g.account')} foot={t('S7.account.foot')}>
            <Row icon="log-out" title={t('S7.signoutAll')} onPress={() => void sensitive(() => setAsk('signOutAll'))} />
            <Row icon="hard-drive-download" title={t('S7.export')} onPress={() => void sensitive(() => setAsk('export'))} />
            <Row title={t('S7.delete')} color={destructive} chevron a11y={`${t('S7.delete')}, ${t('S7.delete.a11y')}`}
              onPress={() => void sensitive(() => setAsk('delete'))} />
          </Group>
        )}
        {!v.demo ? (
          <Button variant="text" label={t('S7.signout')} onPress={() => setAsk('signOut')} block={false} style={{ alignSelf: 'center', marginTop: 16 }} />
        ) : null}
      </ScrollView>

      {/* C9 choice sheets */}
      <Sheet open={choice === 'lang'} title={t('S7.lang')} onClose={() => setChoice(null)}>
        <ChoiceList value={v.lang} options={[{ key: 'fr', label: 'Français' }, { key: 'en', label: 'English' }]}
          onChange={(k) => { setChoice(null); if (k !== v.lang) a.onLang(k); }} />
      </Sheet>
      <Sheet open={choice === 'currency'} title={t('S7.currency')} onClose={() => setChoice(null)}>
        <ChoiceList value={v.currency} options={CURRENCIES.map((k) => ({ key: k, label: k === 'XOF' ? 'F CFA (XOF)' : k === 'XAF' ? 'F CFA (XAF)' : k === 'EUR' ? 'Euro (EUR)' : 'Dollar US (USD)' }))}
          onChange={(k) => { setChoice(null); if (k !== v.currency) a.onCurrency(k); }} />
      </Sheet>
      <Sheet open={choice === 'theme'} title={t('S7.theme')} onClose={() => setChoice(null)}>
        <ChoiceList value={v.theme} options={(['system', 'dark', 'light'] as const).map((k) => ({ key: k, label: themeLabel(k) }))}
          onChange={(k) => { setChoice(null); if (k !== v.theme) a.onTheme(k); }} />
      </Sheet>
      <Sheet open={choice === 'unlock'} title={t('S7.unlock')} onClose={() => setChoice(null)}>
        <ChoiceList value={v.unlock} options={v.unlockOptions.map((k) => ({ key: k, label: unlockLabel(k),
          subtitle: k === 'pin' && !v.hasPin ? t('S7.unlock.needPin') : undefined }))}
          onChange={(k) => { setChoice(null); if (k !== v.unlock) void sensitive(() => a.onUnlock(k)); }} />
      </Sheet>
      <Sheet open={choice === 'autolock'} title={t('S7.autolock')} onClose={() => setChoice(null)}>
        <ChoiceList value={String(delay)} options={LOCK_DELAYS_S.map((s) => ({ key: String(s), label: t('S7.autolock.v', { n: s / 60 }) }))}
          onChange={(k) => { setChoice(null); if (Number(k) !== delay) a.onLockDelay(Number(k)); }} />
      </Sheet>

      {/* §3 Montants visibles */}
      <Sheet open={amounts} title={t('S7.amounts.title')} onClose={() => setAmounts(false)}
        footer={(
          <View style={{ gap: 4 }}>
            <Button label={t('S7.amounts.show')} block onPress={() => { setAmounts(false); void sensitive(() => a.onShowAmounts(true)); }} />
            <Button variant="text" label={t('S7.amounts.keep')} block onPress={() => setAmounts(false)} />
          </View>
        )}>
        <Txt v="body" tone="secondary">{t('S7.amounts.text')}</Txt>
      </Sheet>

      <ThresholdSheet open={thText !== null} text={thText ?? ''} err={thErr} busy={busy} onClose={() => { setThText(null); setThErr(null); }}
        onSave={() => void saveThreshold()} onType={(d) => { setThErr(null); setThText((x) => typeThreshold(x ?? '', d)); }} onClear={() => setThText('')} />

      {/* Accords (O12 list with versions) */}
      <Sheet open={consentsOpen} size="tall" title={t('S7.consents')} onClose={() => setConsentsOpen(false)}>
        <ListCard inset="none">
          {v.consents.map((k) => {
            const name = k.kind === 'service' ? t('O12.service') : k.kind === 'ai_categorisation' ? t('O12.ai') : t('O12.crash');
            const sub = [t('O12.version', { v: k.version }), k.at ? formatDate(new Date(k.at), v.tz, v.lang, true) : null].filter(Boolean).join(' · ');
            if (k.kind === 'service') return <ListRow key={k.kind} title={name} subtitle={sub} trailing={<Icon name="check" size={20} color={c.text.secondary} />} />;
            return (
              <ListRow key={k.kind} title={name} subtitle={sub} trailing={<Switch on={k.granted} />}
                a11yLabel={`${name}, ${k.granted ? 'activé' : 'désactivé'}`}
                onPress={() => void a.onConsent(k.kind, !k.granted).then((r) => { if (r !== 'ok') fail(r); })} />
            );
          })}
        </ListCard>
        <Txt v="caption" tone="secondary" style={{ marginTop: 8, marginBottom: 16 }}>{t('O12.line')}</Txt>
      </Sheet>

      {/* À propos */}
      <Sheet open={about} title={t('S7.about')} onClose={() => setAbout(false)}>
        <Txt v="body">{t('S7.about.text')}</Txt>
        <Txt v="caption" tone="secondary" style={{ marginTop: 4 }}>{t('S7.about.version', { v: v.version })}</Txt>
        <Txt v="caption" tone="secondary" style={{ marginTop: 12, marginBottom: 16 }}>{t('O12.service.details')}</Txt>
      </Sheet>

      <Dialog open={ask === 'signOutAll'} title={t('S7.signoutAll')} text={t('S7.signoutAll.text')} action={t('S7.signoutAll.action')} destructive
        onAction={() => void runAsk()} onClose={() => setAsk(null)} />
      <Dialog open={ask === 'demoReset'} title={t('S7.demoReset')} text={t('S7.demoReset.text')} action={t('S7.demoReset.action')} destructive
        onAction={() => void runAsk()} onClose={() => setAsk(null)} />
      <Dialog open={ask === 'export'} title={t('S7.export.title')} text={t('S7.export.text')} action={t('S7.export.action')}
        onAction={() => void runExport()} onClose={() => setAsk(null)} />
      <Dialog open={ask === 'delete'} title={t('S7.delete.title')} text={t('S7.delete.text')} action={t('S7.delete.action')} destructive
        typed={{ label: t('S7.delete.field'), word: t('S7.delete.word') }} busy={busy}
        onAction={() => void runDelete()} onClose={() => { if (!busy) setAsk(null); }} />
      <Dialog open={ask === 'signOut'} title={v.demo ? t('settings.leaveDemo') : t('S7.signout')} action={v.demo ? t('settings.leaveDemo') : t('S7.signout')}
        onAction={() => void runAsk()} onClose={() => setAsk(null)} />
    </View>
  );
}

function Mono({ text, seed }: { text: string; seed: string }) {
  return (
    <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: institutionColour(seed), alignItems: 'center', justifyContent: 'center' }}>
      <Txt fixed spec={{ size: 14, lineHeight: 18, weight: 600 }} color={BADGE_TEXT}>{text}</Txt>
    </View>
  );
}
