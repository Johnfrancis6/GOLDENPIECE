/**
 * P9 Performance (screens/s4-placements.md §2, B8.4). Pure view: data in props.
 *  - C12 period bar "Période" (Mois · Année · Depuis le début · Personnalisée
 *    → C9 sheet Du / Au, ≤ 2 years);
 *  - B7 two tiles TWR and TRI (value with the C5 icon / colour, one sentence,
 *    "?" → B12; TRI "non calculable");
 *  - B8 "Ce qui a compté" G7 (Par actif · Par classe), values in points of
 *    performance (the API sends contributions, not amounts), "Voir en tableau";
 *  - B7 wide tile "Effet de change".
 * Custom period: tiles and G7 show skeletons while it loads (≤ 1 s); old
 * values do not stay (S4 §4).
 */
import { useEffect, useState } from 'react';
import { Animated, View } from 'react-native';
import { T, useTheme } from '../../theme';
import { Button, Chip, EmptyState, FailedState, ND, PeriodBar, Sheet, SkeletonBar, Txt, useLargeFont, useReducedMotion, EASE } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { formatDate, type Lang } from '../../lib/format';
import { keyName } from './Portfolio';
import { classKey } from '../../lib/portfolio';
import {
  barLength, bestWorst, customError, dirOf, g7Rows, minusDays, pctOf, pointsOf, returnText, PERIODS,
  type Contribution, type G7Row, type Performance, type Period,
} from '../../lib/risk';
import { HelpButton, TableRow, TableSheet } from '../spending/Pieces';
import { StatTile } from './Risk';
import { FigureHelp, type HelpContent } from './FigureHelp';
import { DateSheet, PickField, fmtDay } from './FormPieces';
import type { CustomRange, CustomState } from '../../state/risk';

const ST = T.block.statTiles;
const SC = T.screen.placements;
const FR = T.block.chartFrame;
const PN = T.chart.posNegBars;

type Tr = ReturnType<typeof useT>;
export type PerfInitial = { help?: HelpKey; level?: 'instrument' | 'class'; table?: boolean; customSheet?: boolean; menu?: boolean };
type HelpKey = 'twr' | 'irr' | 'contribution' | 'fx';

export type PerformanceProps = {
  perf: Performance | null;
  loading: boolean;
  period: Period;
  custom: CustomRange | null;
  customState: CustomState;
  onPeriod: (p: Period, custom?: CustomRange) => void;
  refCurrency: string;
  today: string;
  onRetry: () => void;
  onAddTrade: () => void;
  initial?: PerfInitial;
};

const short = (d: string, lang: Lang, year = false) => formatDate(new Date(d + 'T12:00:00Z'), 'UTC', lang, year);

export function PerformanceSection(p: PerformanceProps) {
  const t = useT();
  const [sheet, setSheet] = useState(!!p.initial?.customSheet);
  const label = (k: Period) => (k === 'custom' && p.custom
    ? `${short(p.custom.from, t.lang)} – ${short(p.custom.to, t.lang)}`
    : t(`P9.period.${k}` as StringKey));
  const bar = (
    <PeriodBar<Period> value={p.period} initialOpen={p.initial?.menu} options={PERIODS.map((k) => ({ key: k, label: label(k) }))}
      onChange={(k) => (k === 'custom' ? setSheet(true) : p.onPeriod(k))} />
  );
  const sheetEl = (
    <CustomSheet open={sheet} today={p.today} initial={p.custom} onClose={() => setSheet(false)}
      onApply={(r) => { setSheet(false); p.onPeriod('custom', r); }} />
  );
  const custom = p.period === 'custom';
  const perf = p.perf;
  if (!perf && !(custom && p.customState === 'loading') && !p.loading) {
    if (custom && p.customState === 'rateLimited') return <View>{bar}<View style={{ marginTop: 16 }}><EmptyState title={t('P9.rate.title')} text={t('P9.rate.text')} /></View>{sheetEl}</View>;
    return <View>{bar}<View style={{ marginTop: 16 }}><FailedState what={t('P9.what')} onRetry={p.onRetry} /></View>{sheetEl}</View>;
  }
  const loading = !perf || (custom && p.customState === 'loading');
  const empty = !!perf && perf.status === 'insufficient' && perf.period === 'ITD' && !perf.contributions.instrument.length;
  if (empty) {
    return (
      <View>
        <EmptyState title={t('P9.empty.title')} text={t('P9.empty.text')} action={{ label: t('P1.empty.trade'), icon: 'plus', onPress: p.onAddTrade }} />
      </View>
    );
  }
  return (
    <View>
      {bar}
      {perf && !loading ? <Txt v="caption" tone="secondary" style={{ marginTop: 4 }}>{periodLine(perf, t)}</Txt> : null}
      <View style={{ marginTop: 16 }}>{loading ? <TilesSkeleton /> : <Tiles perf={perf as Performance} initial={p.initial} />}</View>
      <View style={{ marginTop: SC.blockGap }}>
        {loading ? <G7Skeleton /> : <Contributions perf={perf as Performance} initial={p.initial} />}
      </View>
      <View style={{ marginTop: SC.blockGap }}>{loading ? <TilesSkeleton n={1} /> : <FxTile perf={perf as Performance} refCurrency={p.refCurrency} initial={p.initial} />}</View>
      {sheetEl}
    </View>
  );
}

function periodLine(perf: Performance, t: Tr): string {
  if (!perf.start || !perf.end) return '';
  return t('P9.range', { a: short(perf.start, t.lang, true), b: short(perf.end, t.lang, true) });
}

function insufficientText(perf: Performance, t: Tr): string {
  return perf.status === 'pending' ? t('P9.pending') : t('P9.insufficient');
}

// ── TWR / TRI tiles ────────────────────────────────────────────────────────
function useDirColour() {
  const { c } = useTheme();
  return (v: number | null) => {
    const d = dirOf(v);
    return { colour: d > 0 ? c.gain : d < 0 ? c.loss : undefined, icon: d > 0 ? 'trending-up' as const : d < 0 ? 'trending-down' as const : null };
  };
}

function helpFor(k: HelpKey, perf: Performance, t: Tr, rows?: G7Row[]): HelpContent {
  const lang = t.lang;
  const h = (s: string, o?: Record<string, string | number>) => t(`help.${k}.${s}` as StringKey, o);
  const per = perf.start && perf.end ? t('P9.range', { a: short(perf.start, lang, true), b: short(perf.end, lang, true) }) : '—';
  let yours: string;
  if (k === 'twr') yours = perf.twr === null ? insufficientText(perf, t) : h('yours', { v: returnText(perf.twr, lang).replace(/\s?%$/, '') });
  else if (k === 'irr') yours = perf.irr === null ? h('limits', { r: t('P9.irrWhy') }) : h(perf.annualised ? 'yours' : 'yoursPeriod', { v: returnText(perf.irr, lang).replace(/\s?%$/, '') });
  else if (k === 'fx') yours = perf.currency_effect_total === null ? insufficientText(perf, t) : h('yoursPts', { v: pointsOf(perf.currency_effect_total, lang) });
  else {
    const top = rows?.find((x) => !x.other);
    yours = top && perf.twr !== null ? h('yours', { a: top.name, v: pointsOf(top.value, lang).replace(/\s?pts?$/, ''), total: returnText(perf.twr, lang).replace(/\s?%$/, '') }) : t('P9.g7.none');
  }
  return {
    title: t(`P9.${k}` as StringKey), sentences: [h('definition'), yours, h('read')],
    method: { words: h('method'), rows: [[t('B12.row.period'), per]], limits: k === 'irr' ? t('P9.irrLimits') : h('limits'), formula: t(`help.${k}.formula` as StringKey) },
  };
}

function Tiles({ perf, initial }: { perf: Performance; initial?: PerfInitial }) {
  const t = useT();
  const large = useLargeFont();
  const dc = useDirColour();
  const [help, setHelp] = useState<HelpKey | null>(initial?.help === 'twr' || initial?.help === 'irr' ? initial.help : null);
  const twr = dc(perf.twr), irr = dc(perf.irr);
  const ins = perf.status !== 'ok';
  return (
    <View>
      <View style={{ flexDirection: large ? 'column' : 'row', flexWrap: large ? 'nowrap' : 'wrap', gap: ST.layout.gap }}>
        <StatTile label={t('P9.twr')} value={perf.twr === null ? null : returnText(perf.twr, t.lang)} colour={twr.colour} icon={twr.icon}
          sub={perf.twr === null ? insufficientText(perf, t) : t('P9.twrSub')} large={large} onHelp={() => setHelp('twr')} />
        <StatTile label={t('P9.irr')} value={perf.irr === null ? (ins ? null : t('P9.irrNa')) : returnText(perf.irr, t.lang)} colour={irr.colour} icon={irr.icon}
          sub={perf.irr === null ? (ins ? insufficientText(perf, t) : t('P9.irrNaSub')) : perf.annualised ? t('P9.irrSubYear') : t('P9.irrSub')} large={large} onHelp={() => setHelp('irr')} />
      </View>
      <FigureHelp help={help ? helpFor(help, perf, t) : null} onClose={() => setHelp(null)} />
    </View>
  );
}

function FxTile({ perf, refCurrency, initial }: { perf: Performance; refCurrency: string; initial?: PerfInitial }) {
  const t = useT();
  const large = useLargeFont();
  const [help, setHelp] = useState(initial?.help === 'fx');
  const v = perf.currency_effect_total;
  const ref = refCurrency === 'XOF' || refCurrency === 'XAF' ? 'F CFA' : refCurrency === 'EUR' ? t('P9.fx.eur') : refCurrency;
  const d = dirOf(v);
  const sub = v === null ? insufficientText(perf, t) : d > 0 ? t('P9.fx.up', { ref }) : d < 0 ? t('P9.fx.down', { ref }) : t('P9.fx.flat');
  return (
    <View>
      <StatTile wide label={t('P9.fx')} value={v === null ? null : pointsOf(v, t.lang)} sub={sub} large={large} onHelp={() => setHelp(true)} />
      <FigureHelp help={help ? helpFor('fx', perf, t) : null} onClose={() => setHelp(false)} />
    </View>
  );
}

// ── B8 + G7 "Ce qui a compté" ──────────────────────────────────────────────
function nameOf(level: 'instrument' | 'class', t: Tr) {
  return (c: Contribution) => (level === 'class' ? keyName('class', classKey(c.key), t) : c.name ?? c.key);
}

function Contributions({ perf, initial }: { perf: Performance; initial?: PerfInitial }) {
  const t = useT();
  const [lv, setLv] = useState<'instrument' | 'class'>(initial?.level ?? 'instrument');
  const [table, setTable] = useState(!!initial?.table);
  const [help, setHelp] = useState(initial?.help === 'contribution');
  // classes: merge etf + index proxy etc. into the G4 class names
  const items = lv === 'class' ? mergeClasses(perf.contributions.class) : perf.contributions.instrument;
  const rows = g7Rows(items, nameOf(lv, t)).map((x) => (x.other ? { ...x, name: t('G4.other') } : x));
  const { best, worst } = bestWorst(rows);
  const summary = !rows.length ? t('P9.g7.none')
    : best && worst ? t('P9.g7.sum', { a: best.name, b: worst.name })
    : best ? t('P9.g7.sumBest', { a: best.name }) : worst ? t('P9.g7.sumWorst', { b: worst.name }) : t('P9.g7.flat');
  const total = perf.twr;
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Txt v="titleSection" accessibilityRole="header" style={{ flexShrink: 1 }}>{t('P9.g7')}</Txt>
        <HelpButton label={t('B7.helpA11y', { name: t('P9.g7') })} onPress={() => setHelp(true)} />
      </View>
      <Txt v="caption" tone="secondary" style={{ marginTop: FR.summary.gapTop }}>{summary}</Txt>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: FR.selector.gapTop }} accessibilityRole="radiogroup">
        <Chip label={t('P9.g7.byAsset')} selected={lv === 'instrument'} onPress={() => setLv('instrument')} />
        <Chip label={t('P9.g7.byClass')} selected={lv === 'class'} onPress={() => setLv('class')} />
      </View>
      {rows.length ? <View style={{ marginTop: FR.chartGapTop }}><G7 rows={rows} redrawKey={lv} /></View> : null}
      {rows.length ? (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: FR.controlsGapTop }}>
          <Button variant="text" size="small" label={t('G3.table')} onPress={() => setTable(true)} style={{ marginRight: -12 }} />
        </View>
      ) : null}
      <TableSheet open={table} title={t('P9.g7')} onClose={() => setTable(false)}>
        <TableRow head cells={[t('P9.col.name'), t('P9.col.value'), t('P9.col.share')]} />
        {rows.map((x) => (
          <TableRow key={x.key} cells={[x.name, pointsOf(x.value, t.lang), total ? pctOf(x.value / total, t.lang) : '—']} />
        ))}
      </TableSheet>
      <FigureHelp help={help ? helpFor('contribution', perf, t, rows) : null} onClose={() => setHelp(false)} />
    </View>
  );
}

function mergeClasses(items: Contribution[]): Contribution[] {
  const m = new Map<string, Contribution>();
  for (const x of items) {
    const k = classKey(x.key);
    const p = m.get(k);
    m.set(k, p ? { ...p, contribution: (p.contribution ?? 0) + (x.contribution ?? 0) } : { ...x, key: k === 'funds' ? 'etf' : x.key });
  }
  return [...m.values()];
}

/** G7 rows: label line (name left, signed value right in gain / loss), 12 dp bar from a centre zero axis. */
export function G7({ rows, redrawKey }: { rows: G7Row[]; redrawKey?: string }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const large = useLargeFont();
  const reduced = useReducedMotion();
  const [w, setW] = useState(0);
  const max = Math.max(...rows.map((x) => Math.abs(x.value)), 0);
  const half = w / 2;
  const grow = useState(() => rows.map(() => new Animated.Value(reduced ? 1 : 0)))[0];
  const fade = useState(() => new Animated.Value(1))[0];
  useEffect(() => {
    if (reduced) { grow.forEach((g) => g.setValue(1)); return; }
    grow.forEach((g) => g.setValue(0));
    Animated.stagger(PN.motion.stagger, grow.slice(0, 7).map((g) => Animated.timing(g, { toValue: 1, duration: PN.motion.grow, easing: EASE.enter, useNativeDriver: ND }))).start();
  }, [grow, reduced]);
  useEffect(() => {
    if (reduced || !redrawKey) return;
    fade.setValue(0.2);
    Animated.timing(fade, { toValue: 1, duration: T.motion.duration.quick, useNativeDriver: ND }).start();
  }, [redrawKey, fade, reduced]);
  const axis = PN.zeroAxis[scheme];
  return (
    <Animated.View style={{ opacity: fade, gap: PN.rowGap }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {rows.map((x, i) => {
        const d = dirOf(x.value);
        const colour = d > 0 ? c.gain : d < 0 ? c.loss : c.text.secondary;
        const len = barLength(x.value, max, half);
        const value = <Txt spec={{ ...PN.value, tabular: true }} color={colour}>{pointsOf(x.value, t.lang)}</Txt>;
        const g = grow[i] ?? grow[grow.length - 1];
        return (
          <View key={x.key} accessible accessibilityLabel={t(d > 0 ? 'P9.g7.a11yUp' : d < 0 ? 'P9.g7.a11yDown' : 'P9.g7.a11yFlat', { n: x.name, v: pointsOf(Math.abs(x.value), t.lang).replace('+', '') })}>
            {large ? (
              <View><Txt spec={PN.label}>{x.name}</Txt>{value}</View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                <Txt spec={PN.label} style={{ flex: 1 }}>{x.name}</Txt>
                {value}
              </View>
            )}
            <View style={{ height: PN.barHeight + 2 * PN.zeroAxis.overhang, marginTop: PN.labelGap }}>
              <View style={{ position: 'absolute', left: half - PN.zeroAxis.width / 2, top: 0, bottom: 0, width: PN.zeroAxis.width, backgroundColor: axis }} />
              {d !== 0 && w ? (
                <Animated.View style={{ position: 'absolute', top: PN.zeroAxis.overhang, height: PN.barHeight, width: len, borderRadius: PN.radius, backgroundColor: colour,
                  left: d > 0 ? half : half - len,
                  transform: [{ translateX: g.interpolate({ inputRange: [0, 1], outputRange: [d > 0 ? -len / 2 : len / 2, 0] }) }, { scaleX: g }] }} />
              ) : null}
            </View>
          </View>
        );
      })}
    </Animated.View>
  );
}

// ── Custom period sheet (C9) ───────────────────────────────────────────────
function CustomSheet({ open, today, initial, onClose, onApply }: {
  open: boolean; today: string; initial: CustomRange | null; onClose: () => void; onApply: (r: CustomRange) => void;
}) {
  const t = useT();
  const [from, setFrom] = useState(initial?.from ?? minusDays(today, 90));
  const [to, setTo] = useState(initial?.to ?? today);
  const [pick, setPick] = useState<'from' | 'to' | null>(null);
  const err = customError(from, to, today);
  return (
    <>
      <Sheet open={open && !pick} title={t('P9.custom.title')} onClose={onClose}
        footer={<Button label={t('P9.custom.apply')} disabled={!!err} onPress={() => onApply({ from, to })} block />}>
        <View style={{ gap: 16, paddingBottom: 8 }}>
          <PickField label={t('P9.custom.from')} icon="calendar" value={fmtDay(from, t.lang)} onPress={() => setPick('from')}
            error={err === 'order' ? t('P9.custom.order') : undefined} />
          <PickField label={t('P9.custom.to')} icon="calendar" value={fmtDay(to, t.lang)} onPress={() => setPick('to')}
            error={err === 'long' ? t('P9.custom.long') : err === 'future' ? t('P9.custom.future') : undefined} />
          <Txt v="caption" tone="secondary">{t('P9.custom.note')}</Txt>
        </View>
      </Sheet>
      {pick === 'from' ? <DateSheet open value={from} today={today} title={t('P9.custom.from')} onClose={() => setPick(null)} onPick={(d) => { setFrom(d); setPick(null); }} /> : null}
      {pick === 'to' ? <DateSheet open value={to} today={today} title={t('P9.custom.to')} onClose={() => setPick(null)} onPick={(d) => { setTo(d); setPick(null); }} /> : null}
    </>
  );
}

function TilesSkeleton({ n = 2 }: { n?: number }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: ST.layout.gap }} importantForAccessibility="no-hide-descendants" accessibilityLabel="…">
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={{ flexBasis: '40%', flexGrow: 1, borderRadius: 12, backgroundColor: c.surface1, padding: 16, gap: 8 }}>
          <SkeletonBar width={60} height={12} /><SkeletonBar width={80} height={20} /><SkeletonBar width={130} height={12} />
        </View>
      ))}
    </View>
  );
}

function G7Skeleton() {
  return (
    <View importantForAccessibility="no-hide-descendants">
      <SkeletonBar width={150} height={16} />
      <View style={{ marginTop: 8 }}><SkeletonBar width={240} height={12} /></View>
      <View style={{ marginTop: 24, gap: 18 }}>
        {[0.7, 0.5, 0.35].map((f, i) => (
          <View key={i} style={{ gap: 6 }}>
            <SkeletonBar width={`${f * 100}%`} height={12} />
            <SkeletonBar width={`${f * 50}%`} height={12} radius={3} />
          </View>
        ))}
      </View>
    </View>
  );
}
