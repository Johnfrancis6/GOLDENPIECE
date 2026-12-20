/**
 * S4 P6 asset detail (B8.2, screens/s4-placements.md §3): sub-page header
 * (back + name); hero: class · market caption, C14 proxy tag, price, day
 * change, freshness; B8 frame "Évolution du cours" with C13 range chips
 * 3M · 1A · 5A and the Courbe · Bougies icon segments, G1 line (default) or
 * G6 candles (240 dp), scrub driving the value line, previous / next, table;
 * "Ma position" key-value card + "Ajouter un achat ou une vente"; "Chiffres
 * clés" B7 two tiles (Volatilité, Bêta); attribution line. Pure view.
 */
import { useEffect, useMemo, useState, useId } from 'react';
import { Animated, Pressable, RefreshControl, ScrollView, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { T, useTheme } from '../../theme';
import {
  Button, Card, Chip, FailedState, Icon, ND, SkeletonBar, Tag, TopBar, Txt, useLargeFont, useReducedMotion, type IconName,
} from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { formatAmount, formatChangePct, formatDate, formatTime, type Lang } from '../../lib/format';
import { formatPrice, spokenPrice } from '../../lib/markets';
import { classKey, qtyText, type Position } from '../../lib/portfolio';
import type { Freshness } from '../../lib/home';
import {
  RANGES, betaText, candleGeom, candlesFor, canShowCandles, monotonePath, pctText, positionView, rangeChange, scrubDate, timeLabel,
  timeTicks, valueTicks, xAt, yScale, type Asset, type Candle, type Range,
} from '../../lib/asset';
import { StateBanner } from '../home/HomeScreen';
import { FrameControls, Freshness as FreshLine, HelpButton, HelpSheet, InsufficientBox, TableRow, TableSheet } from '../spending/Pieces';
import { ChangeTag } from './Portfolio';
import sharedFr from '../../i18n/shared.fr.json';
import sharedEn from '../../i18n/shared.en.json';

const M = T.layout.screenMargin;
const FR = T.block.chartFrame;
const B = T.chart.base;
const PLOT_H = T.chart.candlestick.plotHeight;
const LABEL_H = 20;

export type ChartMode = 'line' | 'candles';
export type AssetDetailProps = {
  id: string;
  asset: Asset | null;
  loading: boolean;
  range: Range;
  onRange: (r: Range) => void;
  mode?: ChartMode;
  state: Freshness;
  fetchedAt: number | null;
  tz: string;
  now: number;
  hidden: boolean;
  onBack: () => void;
  onRetry: () => void;
  onTrade: (side?: 'buy') => void;
  onPull?: () => void;
  pulling?: boolean;
  /** dev gallery: start with a scrubbed point */
  initialScrub?: number;
  initialTable?: boolean;
};

export function AssetDetail(p: AssetDetailProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const a = p.asset;
  const title = a?.instrument.name ?? '';
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={p.onBack} title={title} />
      <StateBanner state={a ? p.state : 'fresh'} fetchedAt={p.fetchedAt} now={p.now} tz={p.tz} lang={t.lang} onRetry={p.onRetry} />
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}
        refreshControl={p.onPull ? <RefreshControl refreshing={!!p.pulling} onRefresh={p.onPull} tintColor={c.brand.text} colors={[c.brand.text]} progressBackgroundColor={c.surface2} /> : undefined}
        contentContainerStyle={{ paddingHorizontal: M, paddingTop: 8, paddingBottom: insets.bottom + 32 }}>
        {!a ? (p.loading ? <AssetSkeleton /> : <FailedState what={t('P6.what')} onRetry={p.onRetry} />) : <Body {...p} asset={a} />}
      </ScrollView>
    </View>
  );
}

function Body(p: AssetDetailProps & { asset: Asset }) {
  const a = p.asset;
  return (
    <View>
      <Hero a={a} tz={p.tz} />
      <View style={{ marginTop: T.screen.placements.blockGap }}>
        <ChartFrame a={a} range={p.range} onRange={p.onRange} initialMode={p.mode} tz={p.tz} fetchedAt={p.fetchedAt}
          initialScrub={p.initialScrub} initialTable={p.initialTable} />
      </View>
      <View style={{ marginTop: T.screen.placements.blockGap }}>
        <MyPosition a={a} hidden={p.hidden} onTrade={p.onTrade} />
      </View>
      <View style={{ marginTop: T.screen.placements.blockGap }}>
        <KeyFigures a={a} />
      </View>
      <Attribution a={a} />
    </View>
  );
}

// ── hero ───────────────────────────────────────────────────────────────────
function quoteOf(a: Asset, price: number) {
  return { price, freshness: a.stats.freshness === 'manual' ? 'daily' as const : a.stats.freshness, currency: a.instrument.currency, unit: a.instrument.unit, class: a.instrument.class };
}

function freshText(a: Asset, tz: string, t: ReturnType<typeof useT>): string | null {
  const s = a.stats;
  if (!s.as_of) return null;
  const d = new Date(s.as_of.length > 10 ? s.as_of : s.as_of + 'T12:00:00Z');
  if (s.freshness === 'monthly') return t('P6.asOfMonth', { month: scrubDate(s.as_of.slice(0, 10), 'month', t.lang) });
  if (s.freshness === 'delayed') return t('P6.asOf', { date: formatDate(d, tz, t.lang), time: formatTime(d, tz) });
  return t('P6.asOfDay', { date: formatDate(d, tz, t.lang) });
}

function Hero({ a, tz }: { a: Asset; tz: string }) {
  const t = useT();
  const large = useLargeFont();
  const groupKey = a.instrument.group ? (`P7.group.${a.instrument.group}` as StringKey) : null;
  const caption = [t(`B10.class.${classKey(a.instrument.class)}` as StringKey), groupKey ? t(groupKey) : null].filter(Boolean).join(' · ');
  const last = a.stats.last ?? a.candles[a.candles.length - 1]?.[4] ?? null;
  const price = last === null ? '—' : formatPrice(quoteOf(a, last), t.lang);
  const ch = a.stats.change_1d;
  const fresh = freshText(a, tz, t);
  const proxy = a.instrument.proxy_of && a.instrument.class === 'etf' ? t('P7.sub.proxy', { t: a.instrument.id, of: a.instrument.proxy_of }) : null;
  const a11y = [a.instrument.name, caption.replace(/ · /g, ', '), proxy ?? '', last === null ? '' : spokenPrice(quoteOf(a, last), t.lang),
    ch === null ? '' : `${formatChangePct(ch, t.lang)} ${t('P6.today')}`, fresh ?? ''].filter(Boolean).join(', ');
  return (
    <View accessible accessibilityLabel={a11y}>
      <Txt v="caption" tone="secondary">{caption}</Txt>
      {proxy ? <View style={{ marginTop: 6, alignSelf: 'flex-start' }}><Tag label={proxy} /></View> : null}
      <Txt v="amountHero" style={{ marginTop: 6 }} numberOfLines={large ? 2 : 1}>{price}</Txt>
      {ch !== null && a.stats.freshness !== 'monthly' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
          <ChangeTag pct={ch} />
          <Txt v="caption" tone="secondary">{t('P6.today')}</Txt>
        </View>
      ) : null}
      {fresh ? <Txt spec={T.block.networthHeader.dayLine} tone="secondary" style={{ marginTop: 6 }}>{fresh}</Txt> : null}
    </View>
  );
}

// ── B8 frame with G1 / G6 ──────────────────────────────────────────────────
function ChartFrame({ a, range, onRange, initialMode, tz, fetchedAt, initialScrub, initialTable }: {
  a: Asset; range: Range; onRange: (r: Range) => void; initialMode?: ChartMode; tz: string; fetchedAt: number | null;
  initialScrub?: number; initialTable?: boolean;
}) {
  const { c } = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const candlesOk = canShowCandles(a);
  const [modeState, setMode] = useState<ChartMode>(initialMode ?? 'line');
  const mode: ChartMode = candlesOk ? modeState : 'line';
  const data = useMemo(() => candlesFor(a, mode), [a, mode]);
  const [scrub, setScrub] = useState<number | null>(initialScrub ?? null);
  // previous / next position belongs to the series it was set on (reset when range or mode changes)
  const [stepOf, setStepOf] = useState<{ d: Candle[]; i: number | null }>({ d: data, i: null });
  const step = stepOf.d === data ? stepOf.i : null;
  const [table, setTable] = useState(!!initialTable);
  const fade = useState(() => new Animated.Value(1))[0];
  useEffect(() => {
    if (reduced) return;
    fade.setValue(0.2);
    Animated.timing(fade, { toValue: 1, duration: T.motion.duration.quick, useNativeDriver: ND }).start();
  }, [mode, range, a, fade, reduced]);
  const active = scrub ?? step;
  const interval = a.interval === 'month' ? 'month' : mode === 'candles' && range === '1Y' ? 'week' : 'day';
  const ch = rangeChange(a.candles); // same sentence for the line and the candles
  const period = t(`P6.period.${range}` as StringKey);
  const summary = !ch ? t('P6.insufficient')
    : Math.round(ch.pct * 10) === 0 ? t('P6.sum.flat', { period })
    : t(ch.pct > 0 ? 'P6.sum.up' : 'P6.sum.down', { p: formatChangePct(Math.abs(ch.pct), t.lang).replace(/^[+−]/, ''), period });
  const fmt = (v: number) => formatPrice(quoteOf(a, v), t.lang);
  const shown = active !== null ? data[active] : data[data.length - 1];
  const value = shown ? fmt(shown[4]) : '—';
  const dir = ch ? (Math.round(ch.pct * 10) === 0 ? 0 : Math.sign(ch.pct)) : 0;
  const colour = dir > 0 ? c.gain : dir < 0 ? c.loss : c.text.secondary;
  const num = (v: number) => fmt(v).replace(/[^\d\s,.  −-]/g, '').trim();
  const changeLine = active !== null && shown ? (
    <View accessible accessibilityLiveRegion="polite"
      accessibilityLabel={`${scrubDate(shown[0], interval, t.lang)}, ${mode === 'candles' ? t('P6.ohlcA11y', { o: fmt(shown[1]), h: fmt(shown[2]), l: fmt(shown[3]), c: fmt(shown[4]) }) : fmt(shown[4])}`}>
      <Txt spec={{ size: FR.change.size, lineHeight: FR.change.lineHeight, weight: 400 }} tone="secondary">{scrubDate(shown[0], interval, t.lang)}</Txt>
      {mode === 'candles' ? <Txt spec={{ size: 12, lineHeight: 16, weight: 500, tabular: true }} tone="secondary">{t('P6.ohlc', { o: num(shown[1]), h: num(shown[2]), l: num(shown[3]), c: num(shown[4]) })}</Txt> : null}
    </View>
  ) : ch ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
      {dir !== 0 ? <Icon name={dir > 0 ? 'trending-up' : 'trending-down'} size={16} color={colour} /> : null}
      <Txt spec={{ size: FR.change.size, lineHeight: FR.change.lineHeight, weight: FR.change.weight, tabular: true }} color={colour}>{formatChangePct(ch.pct, t.lang)}</Txt>
      <Txt spec={{ size: FR.change.size, lineHeight: FR.change.lineHeight, weight: 400 }} tone="secondary">{period}</Txt>
    </View>
  ) : null;
  const move = (d: number) => {
    if (data.length < 2) return;
    setStepOf({ d: data, i: Math.max(0, Math.min(data.length - 1, (step ?? data.length - 1) + d)) });
  };
  return (
    <View>
      <Txt v="titleSection" accessibilityRole="header">{t('P6.chart.title')}</Txt>
      <Txt v="caption" tone="secondary" style={{ marginTop: FR.summary.gapTop }}>{summary}</Txt>
      {data.length >= 2 ? (
        <>
          <Txt v="amountLarge" style={{ marginTop: FR.value.gapTop }} numberOfLines={1}>{value}</Txt>
          <View style={{ marginTop: 2, minHeight: 18 }}>{changeLine}</View>
        </>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: FR.selector.gapTop, gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8, flex: 1 }} accessibilityRole="radiogroup">
          {RANGES.map((r) => (
            <Chip key={r} label={t(`P6.range.${r}` as StringKey)} selected={range === r} onPress={() => onRange(r)}
              a11yLabel={t(`P6.rangeA11y.${r}` as StringKey)} />
          ))}
        </View>
        {candlesOk ? (
          <View style={{ flexDirection: 'row', borderRadius: 20, backgroundColor: c.surface3, padding: 2 }} accessibilityRole="radiogroup">
            <Segment icon="chart-spline" label={t('P6.line')} selected={mode === 'line'} onPress={() => setMode('line')} />
            <Segment icon="chart-candlestick" label={t('P6.candles')} selected={mode === 'candles'} onPress={() => setMode('candles')} />
          </View>
        ) : null}
      </View>
      <View style={{ marginTop: FR.chartGapTop, marginHorizontal: -M }}>
        {data.length < 2 ? (
          <View style={{ marginHorizontal: M }}><InsufficientBox reason={t('P6.insufficient')} /></View>
        ) : (
          <Animated.View style={{ opacity: fade }} accessible accessibilityRole="image" accessibilityLabel={summary}>
            <PriceChart data={data} mode={mode} range={range} active={active} onScrub={setScrub} />
          </Animated.View>
        )}
      </View>
      {data.length >= 2 ? (
        <FrameControls onPrev={() => move(-1)} onNext={() => move(1)} onTable={() => setTable(true)} prevLabel={t('P6.prev')} nextLabel={t('P6.next')} />
      ) : null}
      <FreshLine text={fetchedAt ? freshText(a, tz, t) : null} />
      <TableSheet open={table} title={t('P6.table')} onClose={() => setTable(false)}>
        {mode === 'candles' ? (
          <>
            <OhlcRow head cells={[t('P6.col.date'), t('P6.col.o'), t('P6.col.h'), t('P6.col.l'), t('P6.col.c')]} />
            {[...data].reverse().map((x) => (
              <OhlcRow key={x[0]} cells={[shortDate(x[0], interval, t.lang), num(x[1]), num(x[2]), num(x[3]), num(x[4])]}
                a11y={`${scrubDate(x[0], interval, t.lang)}, ${t('P6.ohlcA11y', { o: fmt(x[1]), h: fmt(x[2]), l: fmt(x[3]), c: fmt(x[4]) })}`} />
            ))}
          </>
        ) : (
          <>
            <TableRow head cells={[t('P6.col.date'), t('P6.col.c')]} />
            {[...data].reverse().map((x) => <TableRow key={x[0]} cells={[scrubDate(x[0], interval, t.lang), fmt(x[4])]} />)}
          </>
        )}
      </TableSheet>
    </View>
  );
}

function shortDate(d: string, interval: 'day' | 'week' | 'month', lang: Lang): string {
  const t = new Date(d + 'T12:00:00Z');
  const full = formatDate(t, 'UTC', lang, true); // "12 nov. 2026"
  return interval === 'month' ? full.replace(/^\d+\s/, '') : full.replace(/\s?,?\s?\d{4}$/, '') + ` ${String(t.getUTCFullYear()).slice(2)}`;
}

/** "Voir en tableau" row for candles: date + 4 narrow numeric columns (5 columns fit 320 dp at 12/16). */
function OhlcRow({ cells, head, a11y }: { cells: string[]; head?: boolean; a11y?: string }) {
  const { c } = useTheme();
  const large = useLargeFont();
  const spec = { size: 12, lineHeight: 16, weight: head ? 500 : 400, tabular: true };
  const [first, ...rest] = cells;
  if (large) {
    return (
      <View accessible={!head} accessibilityLabel={a11y} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.border.hairline }}>
        <Txt spec={spec} tone={head ? 'secondary' : 'primary'}>{head ? cells.join(' · ') : first}</Txt>
        {head ? null : <Txt spec={spec} tone="secondary">{rest.join(' · ')}</Txt>}
      </View>
    );
  }
  return (
    <View accessible={!head} accessibilityLabel={a11y} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border.hairline }}>
      <Txt spec={spec} tone={head ? 'secondary' : 'primary'} numberOfLines={1} style={{ flex: 1 }}>{first}</Txt>
      {rest.map((x, i) => (
        <Txt key={i} spec={{ ...spec, weight: head ? 500 : 600 }} tone={head ? 'secondary' : 'primary'} align="right" numberOfLines={1} style={{ width: 58 }}>{x}</Txt>
      ))}
    </View>
  );
}

function Segment({ icon, label, selected, onPress }: { icon: IconName; label: string; selected: boolean; onPress: () => void }) {
  const { c, scheme } = useTheme();
  const sel = T.component.chip.selected[scheme];
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={label} hitSlop={4}
      style={{ width: 44, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? sel.fill : 'transparent' }}>
      <Icon name={icon} size={18} color={selected ? sel.text : c.text.secondary} />
    </Pressable>
  );
}

/** G1 line + light area, or G6 candles; value labels right (56 dp gutter), ≤ 4 time labels; scrub = touch and drag. */
export function PriceChart({ data, mode, range, active, onScrub }: {
  data: Candle[]; mode: ChartMode; range: Range; active: number | null; onScrub: (i: number | null) => void;
}) {
  const { c, scheme } = useTheme();
  const t = useT();
  const [w, setW] = useState(360);
  const id = 'pc' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const plotW = Math.max(40, w - B.marginLeft - B.rightGutter);
  const values = mode === 'candles' ? data.flatMap((x) => [x[2], x[3]]) : data.map((x) => x[4]);
  const s = yScale(values, { w: plotW, h: PLOT_H, top: 8, bottom: 8 });
  const slots = mode === 'candles';
  const pts = data.map((x, i) => [xAt(i, data.length, plotW, slots), s.y(x[4])] as [number, number]);
  const lineColour = T.chart.line[scheme];
  const line = mode === 'line' ? monotonePath(pts) : '';
  const area = mode === 'line' ? `${line}L${plotW},${PLOT_H}L0,${PLOT_H}Z` : '';
  const a0 = T.chart.line.area.alphaTop[scheme];
  const stops = Array.from({ length: T.chart.line.area.stops }, (_, i) => i / (T.chart.line.area.stops - 1));
  const geo = mode === 'candles' ? candleGeom(data, plotW, s) : [];
  const ticks = valueTicks(values);
  const times = timeTicks(data.length);
  const idxAt = (x: number) => {
    const px = x - B.marginLeft;
    const i = slots ? Math.floor((px / plotW) * data.length) : Math.round((px / plotW) * (data.length - 1));
    return Math.max(0, Math.min(data.length - 1, i));
  };
  const onTouch = (e: GestureResponderEvent) => onScrub(idxAt(e.nativeEvent.locationX));
  const short = (v: number) => {
    const a = Math.abs(v);
    const n = a >= 1e6 ? `${(v / 1e6).toFixed(1)} M` : a >= 1e4 ? `${(v / 1e3).toFixed(1)} k` : a >= 100 ? v.toFixed(0) : a >= 1 ? v.toFixed(2) : v.toFixed(4);
    return t.lang === 'fr' ? n.replace('.', ',') : n.replace(' ', '');
  };
  const ax = active !== null ? pts[active] : null;
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => true}
      onResponderGrant={onTouch} onResponderMove={onTouch} onResponderRelease={() => onScrub(null)} onResponderTerminate={() => onScrub(null)}>
      <Svg width={w} height={PLOT_H + LABEL_H}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            {stops.map((x) => <Stop key={x} offset={x} stopColor={lineColour} stopOpacity={a0 * Math.pow(1 - x, 1.8)} />)}
          </LinearGradient>
        </Defs>
        {mode === 'line' ? (
          <>
            <Path d={area} fill={`url(#${id})`} transform={`translate(${B.marginLeft},0)`} />
            <Path d={line} stroke={lineColour} strokeWidth={T.chart.line.width} fill="none" strokeLinecap="round" strokeLinejoin="round" transform={`translate(${B.marginLeft},0)`} />
          </>
        ) : geo.map((g, i) => (
          <G key={i}>
            <Line x1={B.marginLeft + g.x} x2={B.marginLeft + g.x} y1={g.wickTop} y2={g.wickBottom} stroke={g.up ? c.gain : c.loss} strokeWidth={1} />
            <Rect x={B.marginLeft + g.bodyX} y={g.top} width={g.bodyW} height={g.height} fill={g.up ? c.gain : c.loss}
              opacity={active === null || active === i ? 1 : 0.45} />
          </G>
        ))}
        {ax ? (
          <>
            <Line x1={B.marginLeft + ax[0]} x2={B.marginLeft + ax[0]} y1={0} y2={PLOT_H} stroke={c.text.secondary} strokeOpacity={B.scrub.line.opacity} strokeWidth={1} />
            {mode === 'line' ? <Circle cx={B.marginLeft + ax[0]} cy={ax[1]} r={B.scrub.point.size / 2} fill={lineColour} stroke={c.bg} strokeWidth={B.scrub.point.ring} /> : null}
          </>
        ) : null}
      </Svg>
      {ticks.map((v, i) => (
        <Txt key={i} spec={{ size: 11, lineHeight: 14, weight: 400, tabular: true }} tone="secondary" fixed
          style={{ position: 'absolute', left: B.marginLeft + plotW + 8, top: Math.max(0, Math.min(PLOT_H - 14, s.y(v) - 7)) }}>{short(v)}</Txt>
      ))}
      {times.map((i, k) => (
        <Txt key={i} spec={{ size: 11, lineHeight: 14, weight: 400 }} tone="secondary" fixed numberOfLines={1}
          style={{ position: 'absolute', top: PLOT_H + 4, width: 60, textAlign: k === 0 ? 'left' : k === times.length - 1 ? 'right' : 'center',
            left: B.marginLeft + Math.max(0, Math.min(plotW - 60, pts[i][0] - (k === 0 ? 0 : k === times.length - 1 ? 60 : 30))) }}>
          {timeLabel(data[i][0], range, t.lang)}
        </Txt>
      ))}
    </View>
  );
}

// ── Ma position ────────────────────────────────────────────────────────────
function MyPosition({ a, hidden, onTrade }: { a: Asset; hidden: boolean; onTrade: (side?: 'buy') => void }) {
  const t = useT();
  const large = useLargeFont();
  const v = positionView(a.my_position);
  if (!v) {
    return (
      <View>
        <Txt v="titleSection" accessibilityRole="header">{t('P6.pos.title')}</Txt>
        <Txt v="body" tone="secondary" style={{ marginTop: 4 }}>{t('P6.pos.none')}</Txt>
        <Button variant="secondary" icon="plus" label={t('P6.pos.buy')} onPress={() => onTrade('buy')} block={false} style={{ alignSelf: 'flex-start', marginTop: 12 }} />
      </View>
    );
  }
  const amt = (m: number, signed = false) => formatAmount(m, v.currency, t.lang, { row: true, hidden, signed });
  const qtyUnit = qtyText({ qty: v.qty, class: a.instrument.class, instrument_id: a.instrument.id } as Position, t.lang);
  const rows: { k: string; v: string; tag?: number | null }[] = [
    ...(v.value !== null ? [{ k: t('P6.pos.value'), v: amt(v.value) }] : []),
    { k: t('P6.pos.qty'), v: qtyUnit },
    ...(v.avgCost !== null ? [{ k: t('P6.pos.avg'), v: amt(v.avgCost) }] : []),
    ...(v.unrealised !== null ? [{ k: t('P6.pos.unrealised'), v: amt(v.unrealised, true), tag: v.unrealisedPct }] : []),
    ...(v.realised ? [{ k: t('P6.pos.realised'), v: amt(v.realised, true) }] : []),
  ];
  return (
    <View>
      <Txt v="titleSection" accessibilityRole="header">{t('P6.pos.title')}</Txt>
      <Card style={{ marginTop: 12, paddingVertical: 4 }}>
        {rows.map((r, i) => (
          <View key={r.k} accessible accessibilityLabel={`${r.k}, ${hidden && r.k !== t('P6.pos.qty') ? t('a11y.hidden') : r.v}${r.tag != null ? `, ${formatChangePct(r.tag, t.lang)}` : ''}`}
            style={{ flexDirection: large ? 'column' : 'row', alignItems: large ? 'flex-start' : 'center', gap: large ? 2 : 12, paddingVertical: 10,
              borderTopWidth: i ? 1 : 0, borderTopColor: 'transparent' }}>
            <Txt v="body" tone="secondary" style={large ? undefined : { flex: 1 }}>{r.k}</Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {r.tag != null ? <ChangeTag pct={r.tag} /> : null}
              <Txt v="amountRow">{r.v}</Txt>
            </View>
          </View>
        ))}
      </Card>
      <Button variant="text" label={t('P6.pos.add')} onPress={() => onTrade()} block={false} style={{ alignSelf: 'flex-start', marginTop: 8, marginLeft: -12 }} />
    </View>
  );
}

// ── Chiffres clés (B7 two tiles) ───────────────────────────────────────────
function KeyFigures({ a }: { a: Asset }) {
  const t = useT();
  const { c } = useTheme();
  const large = useLargeFont();
  const [help, setHelp] = useState<'vol' | 'beta' | null>(null);
  const s = a.stats;
  const self = s.benchmark === a.instrument.id;
  const bench = s.benchmark && !self ? s.benchmark : null;
  const tiles = [
    { k: 'vol' as const, label: t('P6.key.vol'), value: s.vol_ann === null ? null : pctText(s.vol_ann * 100, t.lang),
      sub: s.vol_ann === null ? t('P6.key.volMissing') : t('P6.key.volSub'), help: t('P6.key.volHelp') },
    { k: 'beta' as const, label: t('P6.key.beta'), value: self ? betaText(1, t.lang) : s.beta === null || !bench ? null : betaText(s.beta, t.lang),
      sub: self ? t('P6.key.betaSelf') : s.beta === null || !bench ? t('P6.key.betaMissing') : t('P6.key.betaSub', { b: bench }), help: t('P6.key.betaHelp') },
  ];
  if (a.stats.freshness === 'monthly') return null;
  return (
    <View>
      <Txt v="titleSection" accessibilityRole="header" style={{ marginBottom: 12 }}>{t('P6.key.title')}</Txt>
      <View style={{ flexDirection: large ? 'column' : 'row', gap: T.block.statTiles.layout.gap }}>
        {tiles.map((x) => (
          <View key={x.k} style={{ flex: large ? undefined : 1, borderRadius: T.component.card.radius, backgroundColor: c.surface1, padding: 16, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Txt accessible accessibilityLabel={`${x.label}, ${x.value ?? t('B7.insufficient')}, ${x.sub}`} spec={{ size: 13, lineHeight: 18, weight: 500 }} tone="secondary" style={{ flexShrink: 1 }}>{x.label}</Txt>
              <HelpButton label={t('B7.helpA11y', { name: x.label })} onPress={() => setHelp(x.k)} />
            </View>
            <View style={{ marginTop: 4 }}>
              {x.value === null
                ? <Txt spec={{ size: 15, lineHeight: 22, weight: 500 }}>{t('B7.insufficient')}</Txt>
                : <Txt spec={{ size: 22, lineHeight: 28, weight: 600, tabular: true }}>{x.value}</Txt>}
            </View>
            <Txt v="caption" tone="secondary" numberOfLines={large ? undefined : 2} importantForAccessibility="no">{x.sub}</Txt>
          </View>
        ))}
      </View>
      <HelpSheet open={!!help} title={help ? tiles.find((x) => x.k === help)?.label ?? '' : ''} text={tiles.find((x) => x.k === help)?.help ?? ''} onClose={() => setHelp(null)} />
    </View>
  );
}

function Attribution({ a }: { a: Asset }) {
  const t = useT();
  const attr = (t.lang === 'en' ? sharedEn : sharedFr).attr as Record<string, string>;
  const keys = [...new Set([a.attribution_text_key, a.history_attribution_text_key].filter((k): k is string => !!k).map((k) => k.replace(/^attr\./, '')))];
  const s = keys.map((k) => attr[k]).filter(Boolean);
  if (!s.length) return null;
  return <Txt spec={{ size: 12, lineHeight: 16, weight: 400 }} tone="secondary" style={{ marginTop: 24 }}>{s.join(' ')}</Txt>;
}

function AssetSkeleton() {
  return (
    <View importantForAccessibility="no-hide-descendants">
      <SkeletonBar width={120} height={12} />
      <View style={{ marginTop: 10 }}><SkeletonBar width={180} height={30} /></View>
      <View style={{ marginTop: 10 }}><SkeletonBar width={140} height={12} /></View>
      <View style={{ marginTop: 32 }}><SkeletonBar width={160} height={16} /></View>
      <View style={{ marginTop: 8 }}><SkeletonBar width={240} height={12} /></View>
      <View style={{ marginTop: 16 }}><SkeletonBar width="100%" height={PLOT_H} radius={12} /></View>
    </View>
  );
}
