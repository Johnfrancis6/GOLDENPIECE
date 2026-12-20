/** O13 card pieces (B8.9). O13a / O13b are B19 step screens (route files);
 * here: O13c viewfinder (B24, composed: dark full screen, card-ratio frame with
 * brand corners, C1 buttons), O13e manual entry (C2 card number), O13f bank
 * picker (B21 card variant), O13d confirmed card (bank-card face + M13 sheen),
 * and the OCR bench (debug). Presentational: routes and the gallery feed them. */
import { useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import {
  Banner, Button, Chip, Icon, IconButton, Input, InstitutionBadge, ListCard, ListRow, Sheen, Tag, TopBar, Txt, type SheenHandle,
} from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { checkManual, formatManual, type Brand } from '../../lib/cardscan';
import type { Bank } from '../../state/card';

const M = T.layout.screenMargin;
const BI = T.block.institutionPicker;
const CARD_RATIO = 85.6 / 53.98; // ISO/IEC 7810 ID-1
const VF = { bg: '#000000', dim: 'rgba(0,0,0,0.55)', corner: '#FF7A2F', text: '#FFFFFF', sub: 'rgba(255,255,255,0.72)' };

export const BRAND_KEY: Record<Brand, StringKey> = { visa: 'brand.visa', mastercard: 'brand.mastercard', amex: 'brand.amex', other: 'brand.other' };

// ── O13c viewfinder ─────────────────────────────────────────────────────────
export type ScanViewProps = {
  camera: ReactNode;
  found: string | null; // masked number once stable
  timedOut: boolean;
  unsupported?: boolean;
  onConfirm: () => void;
  onFix: () => void;
  onManual: () => void;
  onClose: () => void;
};

export function ScanView(p: ScanViewProps) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const fw = Math.min(width - 2 * M, 420);
  const fh = Math.round(fw / CARD_RATIO);
  return (
    <View style={{ flex: 1, backgroundColor: VF.bg }}>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>{p.camera}</View>
      <View style={{ paddingTop: insets.top, flex: 1 }}>
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 }}>
          <IconButton icon="x" onPress={p.onClose} a11yLabel={t('O13c.close')} color={VF.text} ghost />
        </View>
        <View style={{ backgroundColor: VF.dim, paddingHorizontal: M, paddingBottom: 20 }}>
          <Txt v="titleScreen" align="center" color={VF.text} accessibilityRole="header">{t('O13c.title')}</Txt>
        </View>
        <View style={{ flexDirection: 'row', height: fh }}>
          <View style={{ flex: 1, backgroundColor: VF.dim }} />
          <Frame w={fw} h={fh} done={!!p.found} />
          <View style={{ flex: 1, backgroundColor: VF.dim }} />
        </View>
        <View style={{ flex: 1, backgroundColor: VF.dim, paddingHorizontal: M, paddingTop: 16 }}>
          {p.found ? null : (
            <Txt v="body" align="center" color={VF.sub} accessibilityLiveRegion="polite">
              {p.unsupported ? t('O13c.unsupported') : p.timedOut ? t('O13c.timeout') : t('O13c.hint')}
            </Txt>
          )}
        </View>
        <View style={{ backgroundColor: VF.dim, paddingHorizontal: M, paddingBottom: insets.bottom + 16, gap: 4 }}>
          {p.found ? (
            <>
              <View accessible accessibilityLabel={`${t('O13c.found')}, ${p.found}`} accessibilityLiveRegion="polite" style={{ alignItems: 'center', marginBottom: 16 }}>
                <Txt v="caption" color={VF.sub}>{t('O13c.found')}</Txt>
                {/* fixed size like the C4 keypad digits: the number must stay on one line at 200 % */}
                <Txt fixed spec={{ size: 22, lineHeight: 30, weight: 600, tabular: true }} color={VF.text} numberOfLines={1}>{p.found}</Txt>
              </View>
              <Button variant="text" label={t('O13c.fix')} onPress={p.onFix} block />
              <Button label={t('O13c.confirm')} onPress={p.onConfirm} block />
            </>
          ) : (
            <Button variant={p.timedOut || p.unsupported ? 'primary' : 'text'} label={t('O13c.manual')} onPress={p.onManual} block />
          )}
        </View>
      </View>
    </View>
  );
}

function Frame({ w, h, done }: { w: number; h: number; done: boolean }) {
  const L = 28, S = 3, R = 14;
  const col = done ? '#4CD68F' : VF.corner;
  const corner = (pos: object, b: object) => <View style={[{ position: 'absolute', width: L, height: L, borderColor: col }, pos, b]} />;
  return (
    <View style={{ width: w, height: h }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {corner({ top: 0, left: 0 }, { borderTopWidth: S, borderLeftWidth: S, borderTopLeftRadius: R })}
      {corner({ top: 0, right: 0 }, { borderTopWidth: S, borderRightWidth: S, borderTopRightRadius: R })}
      {corner({ bottom: 0, left: 0 }, { borderBottomWidth: S, borderLeftWidth: S, borderBottomLeftRadius: R })}
      {corner({ bottom: 0, right: 0 }, { borderBottomWidth: S, borderRightWidth: S, borderBottomRightRadius: R })}
    </View>
  );
}

/** Stand-in for the camera on web / gallery: a dark surface with a card mock-up. */
export function FakeCamera() {
  return <LinearGradient colors={['#2A2622', '#151412', '#0D0D0D']} style={{ flex: 1 }} />;
}

// ── O13e manual entry ──────────────────────────────────────────────────────
export type ManualViewProps = {
  initial?: string;
  denied?: 'once' | 'never' | null;
  busy?: boolean;
  serverError?: string | null;
  onSubmit: (digits: string) => void;
  onBack: () => void;
  onSettings?: () => void;
};

export function ManualView(p: ManualViewProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const [v, setV] = useState(formatManual(p.initial ?? ''));
  const [err, setErr] = useState<string | null>(null);
  const submit = () => {
    const k = checkManual(v);
    if (k === 'ok') { setErr(null); p.onSubmit(v.replace(/\D/g, '')); return; }
    setErr(k === 'invalid' ? t('O13e.invalid') : t('O13e.short'));
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={p.onBack} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: M, paddingBottom: 24, gap: 20 }}>
        <Txt v="titleScreen" accessibilityRole="header" style={{ marginTop: 4 }}>{t('O13e.title')}</Txt>
        {p.denied ? <Banner kind="info" icon="camera-off" text={t('O13e.denied')}
          action={p.denied === 'never' && p.onSettings ? { label: t('O13e.settings'), onPress: p.onSettings } : undefined} /> : null}
        {p.serverError ? <Banner kind="error" text={p.serverError} /> : null}
        <Input label={t('O13e.label')} value={v} help={t('O13e.help')} error={err} leadingIcon="credit-card"
          keyboardType="number-pad" inputMode="numeric" autoComplete="off" importantForAutofill="no" autoCorrect={false} maxLength={23}
          onChangeText={(x) => { setV(formatManual(x)); if (err) setErr(null); }} onSubmitEditing={submit} returnKeyType="done"
          accessibilityLabel={t('O13e.label')} />
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <Icon name="lock" size={16} color={c.text.secondary} />
          <Txt v="caption" tone="secondary" style={{ flex: 1 }}>{t('O13e.keep')}</Txt>
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: M, paddingBottom: insets.bottom + 16 }}>
        <Button label={t('O13e.primary')} onPress={submit} loading={p.busy} block />
      </View>
    </View>
  );
}

// ── O13f bank picker (B21, card variant: banks only, one card, no heading) ─
export function BankView({ last4, banks, busy, error, onPick, onBack }: {
  last4: string; banks: Bank[]; busy?: boolean; error?: string | null; onPick: (b: Bank) => void; onBack: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const other: Bank = { id: 'bank_demo', name: t('b21.other.title') };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={onBack} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: M, paddingBottom: insets.bottom + 32 }}>
        <Txt v="titleScreen" accessibilityRole="header" style={{ marginTop: 4 }}>{t('b21.title.card')}</Txt>
        <View style={{ marginTop: BI.simulation.gapTag }}><Tag label={t('b21.tag')} /></View>
        <Txt v="caption" tone="secondary" style={{ marginTop: BI.simulation.gapLine }}>{t('b21.line.card', { last4 })}</Txt>
        {error ? <View style={{ marginTop: 16 }}><Banner kind="error" text={error} /></View> : null}
        <View style={{ marginTop: BI.group.gapAbove, opacity: busy ? 0.6 : 1 }} pointerEvents={busy ? 'none' : 'auto'}>
          <ListCard>
            {[
              ...banks.map((b) => (
                <ListRow key={b.id} title={b.name} subtitle={t('b21.type.bank')} minHeight={BI.row.minHeight}
                  leading={<InstitutionBadge id={b.id} name={b.name} />} onPress={() => onPick(b)} a11yLabel={`${b.name}, ${t('b21.type.bank')}`} />
              )),
              <ListRow key="other" title={t('b21.other.title')} subtitle={t('b21.other.sub')} minHeight={BI.row.minHeight}
                leading={<InstitutionBadge name={t('b21.other.title')} generic />} onPress={() => onPick(other)} />,
            ]}
          </ListCard>
        </View>
      </ScrollView>
    </View>
  );
}

// ── O13d confirmed card (bank-card face + M13 gold sheen) ──────────────────
const BC = T.colour.bankCard as unknown as { angleDeg: number; stops: { at: number; colour: string }[] };

export function CardFace({ brand, last4, bankName, play = true }: { brand: Brand; last4: string; bankName: string | null; play?: boolean }) {
  const t = useT();
  const sheen = useRef<SheenHandle>(null);
  const amex = brand === 'amex';
  const number = amex ? `•••• •••••• •${last4}` : `•••• •••• •••• ${last4}`;
  return (
    <Pressable onPress={() => sheen.current?.play()} accessible accessibilityLabel={`${t(BRAND_KEY[brand])}, •• ${last4}${bankName ? `, ${bankName}` : ''}`}
      style={{ aspectRatio: CARD_RATIO, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#2A2A2A' }}>
      <LinearGradient colors={BC.stops.map((s) => s.colour) as [string, string, ...string[]]} locations={BC.stops.map((s) => s.at) as [number, number, ...number[]]}
        start={{ x: 0.33, y: 0 }} end={{ x: 0.67, y: 1 }} style={{ flex: 1, padding: 20, justifyContent: 'space-between' }}>
        <Sheen ref={sheen} visible={play} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          {/* the face is a picture of a physical card: fixed size; the same text is under it at full scale */}
          <Txt fixed spec={{ size: 15, lineHeight: 22, weight: 600 }} color="#FFFFFF" numberOfLines={1} style={{ flex: 1 }}>{bankName ?? t('O13d.unknownBank')}</Txt>
          <Icon name="nfc" size={20} color="rgba(255,255,255,0.6)" />
        </View>
        <View style={{ width: 40, height: 30, borderRadius: 6, backgroundColor: '#C9A24A', opacity: 0.85 }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
          <Txt fixed spec={{ size: 17, lineHeight: 24, weight: 600, tabular: true }} color="#FFFFFF" numberOfLines={1}>{number}</Txt>
          <Txt fixed spec={{ size: 13, lineHeight: 18, weight: 600 }} color="rgba(255,255,255,0.8)">{t(BRAND_KEY[brand])}</Txt>
        </View>
      </LinearGradient>
    </Pressable>
  );
}

export function DoneView({ brand, last4, bank, onDone }: { brand: Brand; last4: string; bank: Bank | null; onDone: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const name = bank?.name ?? null;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: M, paddingBottom: 24 }}>
        <View style={{ marginTop: 24 }}><CardFace brand={brand} last4={last4} bankName={name} /></View>
        <Txt v="titleScreen" align="center" accessibilityRole="header" style={{ marginTop: 32 }}>{t('O13d.title')}</Txt>
        <Txt v="body" tone="secondary" align="center" style={{ marginTop: 8 }}>{t('O13d.bank', { bank: name ?? t('O13d.unknownBank') })}</Txt>
      </ScrollView>
      <View style={{ paddingHorizontal: M, paddingBottom: insets.bottom + 16 }}>
        <Button label={t('O13d.primary')} onPress={onDone} block />
      </View>
    </View>
  );
}

// ── OCR bench (debug build): ✓ / ✗ and time only; nothing sent or stored ──
export type BenchCond = 'day' | 'indoor' | 'low';
export type BenchTry = { cond: BenchCond; ok: boolean; ms: number | null; why?: 'misread' | 'timeout' };

export function benchSummary(tries: BenchTry[], cond: BenchCond) {
  const xs = tries.filter((x) => x.cond === cond);
  const times = xs.filter((x) => x.ok && x.ms != null).map((x) => x.ms as number).sort((a, b) => a - b);
  const med = times.length ? times[Math.floor((times.length - 1) / 2)] / 1000 : null;
  return { n: xs.length, ok: xs.filter((x) => x.ok).length, med };
}

export function BenchView({ camera, last4, onLast4, cond, onCond, running, onStart, onStop, tries, onReset, onBack }: {
  camera: ReactNode; last4: string; onLast4: (s: string) => void; cond: BenchCond; onCond: (c: BenchCond) => void;
  running: boolean; onStart: () => void; onStop: () => void; tries: BenchTry[]; onReset: () => void; onBack: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const last = tries[tries.length - 1];
  const conds: BenchCond[] = ['day', 'indoor', 'low'];
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={onBack} title={t('bench.title')} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: M, paddingBottom: insets.bottom + 24, gap: 16 }}>
        <Txt v="caption" tone="secondary">{t('bench.line')}</Txt>
        <Input label={t('bench.last4')} value={last4} onChangeText={(x) => onLast4(x.replace(/\D/g, '').slice(0, 4))}
          keyboardType="number-pad" maxLength={4} secureTextEntry autoComplete="off" />
        <Txt v="bodyStrong">{t('bench.cond')}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {conds.map((k) => <Chip key={k} label={t(`bench.${k}` as StringKey)} selected={cond === k} onPress={() => onCond(k)} />)}
        </View>
        <View style={{ height: 200, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>{running ? camera : null}</View>
        {last ? (
          <Txt spec={{ size: 28, lineHeight: 36, weight: 600 }} align="center" tone={last.ok ? 'gain' : 'loss'} accessibilityLiveRegion="polite">
            {last.ok ? t('bench.ok', { s: ((last.ms ?? 0) / 1000).toFixed(1) }) : last.why === 'timeout' ? t('bench.timeout') : t('bench.bad')}
          </Txt>
        ) : null}
        <Button label={running ? t('bench.stop') : t('bench.start')} variant={running ? 'secondary' : 'primary'} onPress={running ? onStop : onStart}
          disabled={last4.length !== 4} block />
        <Txt v="bodyStrong">{t('bench.results')}</Txt>
        <ListCard>
          {conds.map((k) => {
            const s = benchSummary(tries, k);
            return <ListRow key={k} title={t(`bench.${k}` as StringKey)}
              subtitle={t('bench.row', { ok: s.ok, n: s.n, med: s.med == null ? '–' : s.med.toFixed(1) })} />;
          })}
        </ListCard>
        <Button variant="text" label={t('bench.reset')} onPress={onReset} block />
      </ScrollView>
    </View>
  );
}
