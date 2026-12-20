/**
 * S4 P1 Portefeuille (B8.1): B1-style hero "Valeur nette" + "?" (B12), B8-style
 * "Répartition" (G4 donut + B11 list, chips Classe · Devise · Pays), B10 groups
 * Placements / Immobilier / Dettes; loading, empty, failed, hidden, 200 % states.
 * Pure view: data in props.
 */
import { useEffect, useMemo, useState } from 'react';
import { Animated, Pressable, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { T, useTheme } from '../../theme';
import {
  Banner, Button, Chip, EmptyState, Tag, FailedState, Icon, ListCard, ND, Sheet, SkeletonBar, Txt, useLargeFont, useReducedMotion, EASE, type IconName,
} from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { formatAmount, formatAmountShort, formatChangePct, formatDate, formatShare, formatTime, type Lang } from '../../lib/format';
import { countryByIso } from '../../lib/countries';
import {
  DONUT, arcPath, arcs, debtRows, heldPositions, hitSlice, isEmpty, netValue, pricesAsOf, qtyText, rateText, realEstateRows, reStale,
  shareText, slices, subPart, classKey, type Debt, type Grouping, type Portfolio, type Position, type RealEstate, type Slice,
} from '../../lib/portfolio';
import { HelpButton, HelpSheet, SplitAmount } from '../spending/Pieces';

const NH = T.block.networthHeader;
const HR = T.block.holdingRows;
const AL = T.block.allocationList;
const SC = T.screen.placements;
const CT = T.component.changeTag;

export type PortfolioProps = {
  portfolio: Portfolio | null;
  loading: boolean;
  hidden: boolean;
  tz: string;
  now: number;
  onRetry: () => void;
  onAddTrade: () => void;
  onAddRealEstate: () => void;
  onPosition: (x: Position) => void;
  onRealEstate: (x: RealEstate) => void;
  onDebt: (x: Debt) => void;
  pendingTrades?: Set<string>;
  onRejectedTrade?: () => void;
};

export function PortfolioSection(p: PortfolioProps) {
  const t = useT();
  const pf = p.portfolio;
  if (!pf) {
    if (p.loading) return <PortfolioSkeleton />;
    return <FailedState what={t('P1.what')} onRetry={p.onRetry} />;
  }
  if (isEmpty(pf)) {
    return (
      <View>
        {p.onRejectedTrade ? <View style={{ marginBottom: 16 }}><Banner kind="error" text={t('TR.rejected')} action={{ label: t('TR.rejectedOpen'), onPress: p.onRejectedTrade }} /></View> : null}
        <EmptyState title={t('P1.empty.title')} text={t('P1.empty.text')} action={{ label: t('P1.empty.trade'), icon: 'plus', onPress: p.onAddTrade }} />
        <Button variant="text" label={t('S4.add.realEstate')} onPress={p.onAddRealEstate} block={false} style={{ alignSelf: 'center', marginTop: 8 }} />
      </View>
    );
  }
  const hasAssets = pf.totals.investments_ref > 0;
  return (
    <View>
      {p.onRejectedTrade ? (
        <View style={{ marginBottom: 16 }}>
          <Banner kind="error" text={t('TR.rejected')} action={{ label: t('TR.rejectedOpen'), onPress: p.onRejectedTrade }} />
        </View>
      ) : null}
      <Hero pf={pf} hidden={p.hidden} tz={p.tz} />
      {hasAssets ? <View style={{ marginTop: SC.blockGap }}><Allocation pf={pf} hidden={p.hidden} /></View> : null}
      <Groups {...p} pf={pf} />
    </View>
  );
}

// ── hero (B1 structure without glow) ───────────────────────────────────────
function Hero({ pf, hidden, tz }: { pf: Portfolio; hidden: boolean; tz: string }) {
  const { c } = useTheme();
  const t = useT();
  const large = useLargeFont();
  const [help, setHelp] = useState(false);
  const cur = pf.ref_currency;
  const net = netValue(pf);
  const heroText = hidden ? formatAmount(0, cur, t.lang, { hidden: true })
    : large && Math.abs(net) >= 1e7 ? formatAmountShort(net, cur, t.lang) : formatAmount(net, cur, t.lang);
  const ch = pf.change_month;
  const dir = ch ? (Math.round(ch.pct * 10) === 0 ? 0 : Math.sign(ch.abs)) : 0;
  const colour = dir > 0 ? c.gain : dir < 0 ? c.loss : c.text.secondary;
  const asOf = pricesAsOf(pf);
  const asOfText = asOf
    ? asOf.length > 10 ? t('P1.asOf', { date: formatDate(new Date(asOf), tz, t.lang), time: formatTime(new Date(asOf), tz) })
      : t('P1.asOfDay', { date: formatDate(new Date(asOf + 'T12:00:00Z'), tz, t.lang) })
    : null;
  const chAmt = ch ? formatAmount(ch.abs, cur, t.lang, { row: true, signed: true }) : '';
  const chPct = ch ? formatChangePct(ch.pct, t.lang) : '';
  const a11y = [
    t('P1.label'), hidden ? t('a11y.hidden') : formatAmount(net, cur, t.lang),
    ch ? `${hidden ? chPct : `${chAmt}, ${chPct}`} ${t('P1.month')}` : '', asOfText ?? '',
  ].filter(Boolean).join(', ');
  const helpText = [
    t('P1.help.1'),
    t('P1.help.2', {
      net: hidden ? '•••' : formatAmount(net, cur, t.lang, { row: true }),
      assets: hidden ? '•••' : formatAmount(pf.totals.investments_ref, cur, t.lang, { row: true }),
      debts: hidden ? '•••' : formatAmount(pf.totals.debts_ref, cur, t.lang, { row: true }),
    }),
    t('P1.help.3'),
  ].join('\n\n');
  return (
    <View>
      <View accessible accessibilityLabel={a11y}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Txt spec={NH.label} tone="secondary">{t('P1.label')}</Txt>
        </View>
        <View style={{ marginTop: 4 }}><SplitAmount text={heroText} kind="hero" large={large} /></View>
        {ch ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginTop: NH.periodChange.gapTop }}>
            {dir !== 0 ? <Icon name={dir > 0 ? 'trending-up' : 'trending-down'} size={16} color={colour} /> : null}
            <Txt spec={NH.periodChange} color={colour}>{hidden ? chPct : `${chAmt} (${chPct})`}</Txt>
            <Txt spec={NH.periodChange} tone="secondary">{t('P1.month')}</Txt>
          </View>
        ) : null}
        {asOfText ? <Txt spec={NH.dayLine} tone="secondary" style={{ marginTop: NH.dayLine.gapTop }}>{asOfText}</Txt> : null}
      </View>
      {/* "?" outside the grouped label so TalkBack reaches it on its own */}
      <View style={{ position: 'absolute', top: 0, left: 0, flexDirection: 'row' }} pointerEvents="box-none">
        <Txt spec={NH.label} style={{ opacity: 0 }} importantForAccessibility="no">{t('P1.label')}</Txt>
        <View style={{ marginLeft: 4, justifyContent: 'center' }}><HelpButton label={t('P1.helpA11y')} onPress={() => setHelp(true)} /></View>
      </View>
      <HelpSheet open={help} title={t('P1.label')} text={helpText} onClose={() => setHelp(false)} />
    </View>
  );
}

// ── Répartition: G4 + B11 ──────────────────────────────────────────────────
export function keyName(g: Grouping, key: string, t: ReturnType<typeof useT>): string {
  if (key === 'other') return t('G4.other');
  if (g === 'class') return t(`G4.class.${key}` as StringKey);
  if (g === 'currency') return key === 'XOF' || key === 'XAF' ? 'F CFA' : t(`G4.cur.${key}` as StringKey) || key;
  if (key === 'INTL') return t('G4.intl');
  const c = countryByIso(key);
  return c ? (t.lang === 'en' ? c.en : c.fr) : key;
}

function summary(g: Grouping, s: Slice[], t: ReturnType<typeof useT>): string {
  if (!s.length) return '';
  const top = s[0];
  const name = keyName(g, top.key, t);
  const pct = formatShare(top.share * 100, t.lang);
  if (s.length === 1) return t(`G4.sum.one.${g}` as StringKey, { key: g === 'class' ? name.toLowerCase() : name });
  if (g === 'class') return t(`G4.sum.class.${top.key}` as StringKey, { pct });
  return t(`G4.sum.${g}` as StringKey, { key: name, pct });
}

function Allocation({ pf, hidden }: { pf: Portfolio; hidden: boolean }) {
  const t = useT();
  const { scheme } = useTheme();
  const reduced = useReducedMotion();
  const large = useLargeFont();
  const [g, setG] = useState<Grouping>('class');
  const [sel, setSel] = useState<number | null>(null);
  const [others, setOthers] = useState(false);
  const s = useMemo(() => slices(pf, g), [pf, g]);
  const fade = useState(() => new Animated.Value(1))[0];
  useEffect(() => {
    if (reduced) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: T.motion.duration.quick, useNativeDriver: ND }).start();
  }, [g, fade, reduced]);
  const pal = T.colour.chart[scheme];
  const colourOf = (x: Slice) => (x.slot === 'other' ? pal.other : pal.series[x.slot]);
  const total = pf.totals.investments_ref;
  const cur = pf.ref_currency;
  const amt = (m: number) => formatAmount(m, cur, t.lang, { row: true, hidden });
  const toggle = (i: number) => setSel((v) => (v === i ? null : i));
  const sum = summary(g, s, t);
  const groupings: Grouping[] = ['class', 'currency', 'country'];
  const otherSlice = s.find((x) => x.slot === 'other');
  return (
    <View>
      <Txt v="titleSection" accessibilityRole="header">{t('G4.title')}</Txt>
      <Txt v="body" tone="secondary" style={{ marginTop: 4 }}>{sum}</Txt>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }} accessibilityRole="radiogroup">
        {groupings.map((x) => (
          <Chip key={x} label={t(`G4.chip.${x}` as StringKey)} selected={g === x} onPress={() => { setSel(null); setG(x); }}
            a11yLabel={t('G4.chipA11y', { g: t(`G4.chip.${x}` as StringKey).toLowerCase() })} />
        ))}
      </View>
      <Animated.View style={{ opacity: fade }}>
        <View style={{ alignItems: 'center', marginTop: 20 }}>
          <Donut slices={s} colourOf={colourOf} sel={sel} onSelect={(i) => (i === null ? setSel(null) : toggle(i))} a11y={sum} redrawKey={g}>
            {sel === null ? (
              <>
                <Txt v="caption" tone="secondary" align="center" fixed numberOfLines={1}>{t('G4.total')}</Txt>
                <Txt spec={T.chart.donut.centre.value} align="center" fixed numberOfLines={1}>{hidden ? formatAmount(0, cur, t.lang, { row: true, hidden: true }) : formatCentre(total, cur, t.lang, large)}</Txt>
                <Txt spec={T.chart.donut.centre.sub} tone="secondary" align="center" fixed>{countText(g, s, t)}</Txt>
              </>
            ) : (
              <>
                <Txt v="caption" tone="secondary" align="center" fixed numberOfLines={1}>{keyName(g, s[sel].key, t)}</Txt>
                <Txt spec={T.chart.donut.centre.value} align="center" fixed numberOfLines={1}>{hidden ? formatAmount(0, cur, t.lang, { row: true, hidden: true }) : formatCentre(s[sel].value_ref, cur, t.lang, large)}</Txt>
                <Txt spec={T.chart.donut.centre.sub} tone="secondary" align="center" fixed>{shareText(s[sel].share, t.lang)}</Txt>
              </>
            )}
          </Donut>
        </View>
        <ListCard inset="none" style={{ marginTop: 20 }}>
          {s.map((x, i) => (
            <AllocRow key={x.key} name={keyName(g, x.key, t)} colour={colourOf(x)} share={shareText(x.share, t.lang)} amount={amt(x.value_ref)}
              selected={sel === i} onPress={() => { toggle(i); if (x.slot === 'other') setOthers(true); }} />
          ))}
        </ListCard>
      </Animated.View>
      <Sheet open={others && !!otherSlice} title={t('G4.other')} onClose={() => setOthers(false)}>
        <ListCard inset="none">
          {(otherSlice?.keys ?? []).map((k) => (
            <AllocRow key={k.key} name={keyName(g, k.key, t)} share={shareText(k.share, t.lang)} amount={amt(k.value_ref)} />
          ))}
        </ListCard>
        <View style={{ height: 16 }} />
      </Sheet>
    </View>
  );
}

function countText(g: Grouping, s: Slice[], t: ReturnType<typeof useT>): string {
  const n = s.reduce((a, x) => a + (x.keys?.length ?? 1), 0);
  return t(`G4.count.${g}${n === 1 ? '1' : ''}` as StringKey, { n });
}

/** Centre amount: full with the row "F"; abbreviated at large font or when it would not fit the 168 dp hole (G4 §7). Centre texts keep their size: the donut keeps 200 dp and B11 is the readable table. */
function formatCentre(m: number, cur: string, lang: Lang, large: boolean): string {
  const full = formatAmount(m, cur, lang, { row: true });
  return large || full.length > 13 ? formatAmountShort(m, cur, lang).replace(/F CFA$/, 'F') : full;
}

function Donut({ slices: s, colourOf, sel, onSelect, a11y, redrawKey, children }: {
  slices: Slice[]; colourOf: (x: Slice) => string; sel: number | null; onSelect: (i: number | null) => void; a11y: string; redrawKey: string;
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const a = useMemo(() => arcs(s.map((x) => x.share)), [s]);
  const [sweep, setSweep] = useState(reduced ? 360 : 0);
  useEffect(() => {
    if (reduced) return;
    const v = new Animated.Value(0);
    const id = v.addListener(({ value }) => setSweep(value));
    Animated.timing(v, { toValue: 360, duration: T.chart.donut.motion.drawOn.duration, easing: EASE.enter, useNativeDriver: false }).start();
    return () => v.removeListener(id);
  }, [reduced]); // first view only (chip changes cross-fade, G4 §4)
  const centreFade = useState(() => new Animated.Value(reduced ? 1 : 0))[0];
  useEffect(() => {
    if (reduced) return;
    Animated.timing(centreFade, { toValue: 1, duration: 320, delay: 200, useNativeDriver: ND }).start();
  }, [centreFade, reduced]);
  const onPress = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    const r = Math.hypot(x - DONUT.size / 2, y - DONUT.size / 2);
    if (r < 76) { onSelect(null); return; }
    const i = hitSlice(x, y, a);
    if (i !== null) onSelect(i);
  };
  const D = DONUT.size;
  return (
    <Pressable onPress={onPress} accessible accessibilityRole="image" accessibilityLabel={a11y} key={redrawKey}
      style={{ width: D, height: D }}>
      <Svg width={D} height={D}>
        {s.length === 0 ? null : a.map((x, i) => {
          if (x.start >= sweep) return null;
          const end = Math.min(x.end, sweep);
          return (
            <Path key={s[i].key} d={arcPath(x.start, end)} stroke={colourOf(s[i])} strokeWidth={DONUT.stroke} fill="none" strokeLinecap="butt"
              opacity={sel === null || sel === i ? 1 : T.chart.donut.selection.otherOpacity} />
          );
        })}
      </Svg>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', opacity: centreFade }}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

export function AllocRow({ name, colour, share, amount, selected, onPress }: { name: string; colour?: string; share: string; amount: string; selected?: boolean; onPress?: () => void }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const large = useLargeFont();
  const value = (
    <View style={{ alignItems: large ? 'flex-start' : 'flex-end', gap: 2 }}>
      <Txt v="amountRow">{share}</Txt>
      <Txt v="caption" tone="secondary" style={{ fontVariant: ['tabular-nums'] }}>{amount}</Txt>
    </View>
  );
  const sw = colour ? <View style={{ width: AL.swatch.size, height: AL.swatch.size, borderRadius: AL.swatch.radius, backgroundColor: colour, marginTop: large ? 8 : 0 }} /> : null;
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={onPress ? { selected: !!selected } : undefined}
      accessibilityLabel={`${name}, ${share}, ${amount}${selected ? `, ${t('a11y.selected')}` : ''}`}
      style={({ pressed }) => ({ minHeight: 64, paddingHorizontal: 16, paddingVertical: AL.paddingY, justifyContent: 'center',
        backgroundColor: selected ? AL.selectedFill[scheme] : pressed ? c.surface3 : undefined })}>
      <View style={{ flexDirection: 'row', alignItems: large ? 'flex-start' : 'center', gap: AL.swatch.gap }}>
        {sw}
        {large ? (
          <View style={{ flex: 1, gap: 4 }}>
            <Txt v="body">{name}</Txt>
            {value}
          </View>
        ) : (
          <>
            <Txt v="body" style={{ flex: 1 }}>{name}</Txt>
            {value}
          </>
        )}
      </View>
    </Pressable>
  );
}

// ── B10 groups ─────────────────────────────────────────────────────────────
function Groups(p: PortfolioProps & { pf: Portfolio }) {
  const t = useT();
  const pf = p.pf;
  const cur = pf.ref_currency;
  const amt = (m: number, signed = false) => formatAmount(signed ? -m : m, cur, t.lang, { row: true, hidden: p.hidden });
  const pos = heldPositions(pf);
  const re = realEstateRows(pf);
  const debts = debtRows(pf);
  return (
    <View>
      {pos.length ? (
        <Group icon="chart-line" title={t('B10.investments')} subtotal={amt(pf.totals.positions_ref)}>
          {pos.map((x) => <PositionRow key={x.instrument_id} x={x} cur={cur} hidden={p.hidden} now={p.now} tz={p.tz} pending={!!p.pendingTrades?.has(x.instrument_id)} onPress={() => p.onPosition(x)} />)}
        </Group>
      ) : null}
      {re.length ? (
        <Group icon="house" title={t('B10.realEstate')} subtotal={amt(pf.totals.real_estate_ref)}>
          {re.map((x) => <RealEstateRow key={x.id} x={x} cur={cur} hidden={p.hidden} now={p.now} tz={p.tz} pending={!!p.pendingTrades?.has(x.id)} onPress={() => p.onRealEstate(x)} />)}
        </Group>
      ) : null}
      {debts.length ? (
        <Group icon="hand-coins" title={t('B10.debts')} subtotal={amt(pf.totals.debts_ref, true)}>
          {debts.map((x) => <DebtRow key={x.id} x={x} cur={cur} hidden={p.hidden} pending={!!p.pendingTrades?.has(x.id)} onPress={() => p.onDebt(x)} />)}
        </Group>
      ) : null}
    </View>
  );
}

function Group({ icon, title, subtotal, children }: { icon: IconName; title: string; subtotal: string; children: React.ReactNode }) {
  const { c } = useTheme();
  const large = useLargeFont();
  const G = HR.group;
  return (
    <View style={{ marginTop: G.gapBetweenGroups }}>
      <View accessible accessibilityRole="header" accessibilityLabel={`${title}, ${subtotal}`}
        style={{ flexDirection: large ? 'column' : 'row', alignItems: large ? 'flex-start' : 'center', gap: large ? 2 : 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.headingIcon.gap, flex: large ? undefined : 1 }}>
          <Icon name={icon} size={G.headingIcon.size} stroke={G.headingIcon.stroke} color={c.text.secondary} />
          <Txt v="titleSection" style={{ flexShrink: 1 }}>{title}</Txt>
        </View>
        <Txt spec={G.subtotal} tone="secondary">{subtotal}</Txt>
      </View>
      <ListCard inset="none" style={{ marginTop: G.gapUnderHeading }}>{children}</ListCard>
    </View>
  );
}

/** C6 row with B10 rules: 2 lines a side, value column right; 200 %: value under the name. */
export function HoldingRow({ title, sub, value, under, a11y, onPress }: { title: string; sub: string; value: string; under: React.ReactNode; a11y: string; onPress?: () => void }) {
  const { c } = useTheme();
  const large = useLargeFont();
  const R = HR.row;
  const right = (
    <View style={{ alignItems: large ? 'flex-start' : 'flex-end', gap: R.valueLineGap, flexShrink: 0 }}>
      <Txt v="amountRow">{value}</Txt>
      {under}
    </View>
  );
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessible accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={a11y}
      style={({ pressed }) => ({ minHeight: R.minHeight, paddingHorizontal: R.paddingX, paddingVertical: R.paddingY, justifyContent: 'center', backgroundColor: pressed ? c.surface3 : undefined })}>
      {large ? (
        <View style={{ gap: 6 }}>
          <View>
            <Txt v="body">{title}</Txt>
            <Txt v="caption" tone="secondary">{sub}</Txt>
          </View>
          {right}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: R.gap }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt v="body">{title}</Txt>
            <Txt v="caption" tone="secondary">{sub}</Txt>
          </View>
          {right}
        </View>
      )}
    </Pressable>
  );
}

/** C5 change tag: trending icon + signed %, gain / loss fill; ~0 → grey text, no fill. */
export function ChangeTag({ pct }: { pct: number }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const text = formatChangePct(pct, t.lang);
  const flat = Math.round(pct * 10) === 0;
  if (flat) return <Txt spec={{ ...CT.label, tabular: true }} color={c.text.secondary}>{text}</Txt>;
  const k = CT[scheme][pct > 0 ? 'gain' : 'loss'];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, alignSelf: 'flex-start', borderRadius: CT.radius, paddingHorizontal: CT.paddingX, paddingVertical: CT.paddingY, backgroundColor: k.fill }}>
      <Icon name={pct > 0 ? 'trending-up' : 'trending-down'} size={CT.icon.size} stroke={CT.icon.stroke} color={k.text} />
      <Txt spec={{ ...CT.label, tabular: true }} color={k.text}>{text}</Txt>
    </View>
  );
}

export function WarningTag({ label }: { label: string }) {
  const { scheme } = useTheme();
  const k = HR.warningTag[scheme];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderRadius: CT.radius, paddingHorizontal: CT.paddingX, paddingVertical: CT.paddingY, backgroundColor: k.fill }}>
      <Icon name="calendar-clock" size={14} stroke={1.75} color={k.text} />
      <Txt spec={CT.label} color={k.text}>{label}</Txt>
    </View>
  );
}

function PositionRow({ x, cur, hidden, now, tz, pending, onPress }: { x: Position; cur: string; hidden: boolean; now: number; tz: string; pending?: boolean; onPress: () => void }) {
  const t = useT();
  const cls = t(`B10.class.${classKey(x.class)}` as StringKey);
  const sp = subPart(x, now, tz, t.lang);
  const spText = !sp ? null : sp.kind === 'proxy' ? t('B10.proxy', { t: sp.ticker }) : sp.kind === 'stale' ? t('P7.sub.stale', { date: sp.date }) : t(`B10.${sp.kind}` as StringKey);
  const sub = [cls, qtyText(x, t.lang), spText].filter(Boolean).join(' · ');
  const value = formatAmount(x.value_ref, cur, t.lang, { row: true, hidden });
  const pct = x.unrealised_pct;
  const a11y = [x.name, sub.replace(/ · /g, ', '), hidden ? t('a11y.hidden') : value,
    pct === null ? '' : t('B10.a11y.pct', { p: formatChangePct(pct, t.lang) }), pending ? t('TR.pending') : ''].filter(Boolean).join(', ');
  const under = pending ? <Tag label={t('TR.pending')} icon="clock" /> : pct === null ? null : <ChangeTag pct={pct} />;
  return <HoldingRow title={x.name} sub={sub} value={value} under={under} a11y={a11y} onPress={onPress} />;
}

function RealEstateRow({ x, cur, hidden, now, tz, pending, onPress }: { x: RealEstate; cur: string; hidden: boolean; now: number; tz: string; pending?: boolean; onPress: () => void }) {
  const t = useT();
  const stale = reStale(x, now);
  const sub = x.valued_on ? t('B10.valuedOn', { date: formatDate(new Date(x.valued_on + 'T12:00:00Z'), tz, t.lang, true) }) : '';
  const value = formatAmount(x.value_ref ?? 0, cur, t.lang, { row: true, hidden });
  const a11y = [x.name, sub, hidden ? t('a11y.hidden') : value, pending ? t('TR.pending') : stale ? t('B10.stale') : ''].filter(Boolean).join(', ');
  const under = pending ? <Tag label={t('TR.pending')} icon="clock" /> : stale ? <WarningTag label={t('B10.stale')} /> : null;
  return <HoldingRow title={x.name} sub={sub} value={value} under={under} a11y={a11y} onPress={onPress} />;
}

function DebtRow({ x, cur, hidden, pending, onPress }: { x: Debt; cur: string; hidden: boolean; pending?: boolean; onPress: () => void }) {
  const t = useT();
  const rate = x.rate_bp === null ? null : rateText(x.rate_bp, t.lang);
  const sub = [x.lender, rate].filter(Boolean).join(' · ');
  const value = formatAmount(-x.balance_ref, cur, t.lang, { row: true, hidden });
  const mp = x.monthly_payment ? t('B10.perMonth', { amount: formatAmount(x.monthly_payment.m, x.monthly_payment.c, t.lang, { row: true, hidden }) }) : null;
  const a11y = [x.name, x.lender ?? '', rate ? t('B10.a11y.rate', { r: rate }) : '',
    hidden ? t('a11y.hidden') : t('B10.a11y.left', { amount: formatAmount(x.balance_ref, cur, t.lang) }), mp ?? '', pending ? t('TR.pending') : ''].filter(Boolean).join(', ');
  const under = pending ? <Tag label={t('TR.pending')} icon="clock" /> : mp ? <Txt v="caption" tone="secondary">{mp}</Txt> : null;
  return <HoldingRow title={x.name} sub={sub} value={value} under={under} a11y={a11y} onPress={onPress} />;
}

// ── loading ────────────────────────────────────────────────────────────────
function PortfolioSkeleton() {
  const { c } = useTheme();
  return (
    <View accessibilityLabel="…" importantForAccessibility="no-hide-descendants">
      <SkeletonBar width={96} height={12} />
      <View style={{ marginTop: 10 }}><SkeletonBar width={220} height={28} /></View>
      <View style={{ marginTop: 10, gap: 8 }}><SkeletonBar width={180} height={12} /><SkeletonBar width={140} height={10} /></View>
      <View style={{ marginTop: SC.blockGap }}><SkeletonBar width={110} height={16} /></View>
      <View style={{ alignItems: 'center', marginTop: 56 }}>
        <Svg width={DONUT.size} height={DONUT.size}>
          <Circle cx={DONUT.size / 2} cy={DONUT.size / 2} r={DONUT.outer - DONUT.stroke / 2} stroke={c.surface3} strokeWidth={DONUT.stroke} fill="none" />
        </Svg>
      </View>
      <ListCard inset="none" style={{ marginTop: 20 }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 }}>
            <View style={{ flex: 1, gap: 8 }}><SkeletonBar width="55%" /><SkeletonBar width="35%" height={10} /></View>
            <View style={{ alignItems: 'flex-end', gap: 8 }}><SkeletonBar width={64} /><SkeletonBar width={44} height={10} /></View>
          </View>
        ))}
      </ListCard>
    </View>
  );
}
