/**
 * P8 Risque (screens/s4-placements.md §2, B8.4). Pure view: data in props.
 *  - C8 warning banner when a concentration threshold is passed ("Voir"
 *    scrolls to Concentration);
 *  - B7 2 × 2 tiles Volatilité · Perte maximale · VaR 1 mois · Bêta, each "?"
 *    → B12 (neutral scale for risk figures, method sheet) + text button
 *    "Voir VaR 1 jour et CVaR" (C9 sheet with the 4 values);
 *  - B8 "Baisses depuis le sommet": G1 drawdown (1 year, no period bar),
 *    area below zero in `loss`, scrub, "Voir en tableau";
 *  - Concentration: breaches as B10-style rows + "Modifier le seuil" (C9
 *    sheet with the C4 keypad in %), sentence for the others;
 *  - Exposition: C13 chips Classe · Devise · Pays + B11 list without donut;
 *  - Hors calcul de risque: B10 excluded variant.
 */
import { useId, useMemo, useState } from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { T, useTheme } from '../../theme';
import {
  Banner, Button, Chip, EmptyState, FailedState, Icon, Keypad, ListCard, Sheet, SkeletonBar, Tag, Txt, useLargeFont, useToast,
} from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { formatAmount, formatDate, type Lang } from '../../lib/format';
import { monotonePath, timeTicks, xAt } from '../../lib/asset';
import {
  betaOf, betaWord, ddTicks, deepest, exposureRows, figure, minimumFor, noQuoted, okValue, pctOf, peakBefore, scaleKindOf, typeThreshold, validThreshold,
  THRESHOLD_MAX, THRESHOLD_MIN, type ExpAxis, type Figure, type Metric, type Risk,
} from '../../lib/risk';
import { HelpButton, TableRow, TableSheet } from '../spending/Pieces';
import { AllocRow, HoldingRow, keyName } from './Portfolio';
import { FigureHelp, type HelpContent } from './FigureHelp';

const B = T.chart.base;
const ST = T.block.statTiles;
const SC = T.screen.placements;
const FR = T.block.chartFrame;
const DD_H = 160;
const LABEL_H = 20;
const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type Tr = ReturnType<typeof useT>;
export type RiskInitial = { help?: Metric; method?: boolean; varSheet?: boolean; threshold?: string; table?: boolean; scrub?: number; axis?: ExpAxis };
export type RiskProps = {
  risk: Risk | null;
  loading: boolean;
  hidden: boolean;
  refCurrency: string;
  onRetry: () => void;
  onAddTrade: () => void;
  onSetThreshold: (pct: number) => Promise<'ok' | 'offline' | 'error'>;
  /** banner "Voir": y of Concentration inside the section */
  onScrollTo?: (y: number) => void;
  initial?: RiskInitial;
};

const day = (d: string) => new Date(d + 'T12:00:00Z');
const longDate = (d: string, lang: Lang) => formatDate(day(d), 'UTC', lang, true);

/** Amount split into number + unit suffix ("420 000" + "F"), B7 tile rule. */
function splitAmount(minor: number, cur: string, lang: Lang, hidden: boolean): { v: string; unit: string } {
  const s = formatAmount(minor, cur, lang, { row: true });
  const m = s.match(/^(.*?\d)[\s  ]*([^\d\s  ]+)$/) ?? s.match(/^([^\d\s  ]+)[\s  ]*(.*)$/);
  if (!m) return { v: hidden ? '•••' : s, unit: '' };
  const [num, unit] = /\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
  return { v: hidden ? '•••' : num, unit };
}

export function RiskSection(p: RiskProps) {
  const t = useT();
  const r = p.risk;
  const [concY, setConcY] = useState(0);
  if (!r) {
    if (p.loading) return <RiskSkeleton />;
    return <FailedState what={t('P8.what')} onRetry={p.onRetry} />;
  }
  if (r.status === 'pending' && !r.figures.length) return <EmptyState title={t('P8.pending.title')} text={t('P8.pending.text')} />;
  if (noQuoted(r)) {
    return (
      <View>
        <EmptyState title={t('P8.empty.title')} text={t('P8.empty.text')} action={{ label: t('P1.empty.trade'), icon: 'plus', onPress: p.onAddTrade }} />
        {r.excluded.length ? <View style={{ marginTop: SC.blockGap }}><ExcludedList r={r} {...p} /></View> : null}
      </View>
    );
  }
  const br = r.concentration.breaches;
  return (
    <View>
      {br.length ? (
        <View style={{ marginBottom: 16 }}>
          <Banner kind="warning" icon="circle-alert" text={br.length === 1
            ? t('P8.banner.one', { name: br[0].name, p: pctOf(br[0].share, t.lang, 0), s: r.concentration.threshold_pct })
            : t('P8.banner.many', { n: br.length, s: r.concentration.threshold_pct })}
            action={p.onScrollTo ? { label: t('P8.banner.see'), onPress: () => p.onScrollTo?.(concY) } : undefined} />
        </View>
      ) : null}
      <Tiles r={r} {...p} />
      <View style={{ marginTop: SC.blockGap }}><Drawdown r={r} initialTable={p.initial?.table} initialScrub={p.initial?.scrub} /></View>
      <View style={{ marginTop: SC.blockGap }} onLayout={(e) => setConcY(e.nativeEvent.layout.y)}><Concentration r={r} {...p} /></View>
      <View style={{ marginTop: SC.blockGap }}><Exposure r={r} {...p} /></View>
      {r.excluded.length ? <View style={{ marginTop: SC.blockGap }}><ExcludedList r={r} {...p} /></View> : null}
    </View>
  );
}

// ── B7 tiles ───────────────────────────────────────────────────────────────
type TileKey = 'vol' | 'mdd' | 'var' | 'beta';
const METRIC: Record<TileKey, Metric> = { vol: 'vol_ann', mdd: 'max_drawdown', var: 'var95_1m', beta: 'beta' };

function missing(f: Figure | null, r: Risk, t: Tr, long = false): string {
  const n = f ? minimumFor(f.metric, r.minimums) : null;
  return n !== null && f ? t(long ? 'P8.missingLong' : 'P8.missing', { n, m: f.n_obs }) : t('P8.missingNone');
}

export function helpFor(m: Metric, r: Risk, cur: string, hidden: boolean, t: Tr): HelpContent {
  const f = figure(r, m);
  const v = okValue(f);
  const lang = t.lang;
  const amount = (minor: number | null | undefined) => (minor === null || minor === undefined ? '—' : formatAmount(minor, cur, lang, { row: true, hidden }));
  const name: Record<Metric, StringKey> = {
    vol_ann: 'P8.vol', max_drawdown: 'P8.mdd', var95_1m: 'P8.var', var95_1d: 'P8.var1d', cvar95_1m: 'P8.cvar', cvar95_1d: 'P8.cvar1d', beta: 'P8.beta',
  };
  const key = m === 'vol_ann' ? 'volatility' : m === 'max_drawdown' ? 'maxDrawdown' : m === 'beta' ? 'beta' : m.startsWith('cvar') ? 'cvar' : 'var';
  const h = (k: string, o?: Record<string, string | number>) => t(`help.${key}.${k}` as StringKey, o);
  let yours: string;
  if (v === null) yours = missing(f, r, t, true);
  else if (key === 'volatility') yours = h('yours', { v: pctOf(v, lang, 0).replace(/\s?%$/, '') });
  else if (key === 'maxDrawdown') {
    const dp = deepest(r.drawdown);
    const peak = dp ? peakBefore(r.drawdown, dp.d) : null;
    yours = dp && peak ? h('yours', { v: pctOf(v, lang, 1).replace(/\s?%$/, ''), date1: longDate(peak, lang), date2: longDate(dp.d, lang) }) : h('yoursShort', { v: pctOf(v, lang) });
  } else if (key === 'beta') yours = f?.method_key === 'risk.method.beta_own_benchmark' ? t('P8.betaOwn') : h('yours', { b: betaOf(v, lang), b10: betaOf(v * 10, lang).replace(/,00$|\.00$/, '') });
  else if (key === 'var') yours = h(m === 'var95_1d' ? 'yours1d' : 'yours', { amount: amount(f?.value_ref) });
  else yours = h(m === 'cvar95_1d' ? 'yours1d' : 'yours', { amount: amount(f?.value_ref) });
  const read = key === 'volatility' && v !== null ? h(`read.${v * 100 < 10 ? 'low' : v * 100 > 20 ? 'high' : 'mid'}`) : h('read');
  const kind = scaleKindOf(m);
  const scale = kind && v !== null ? { kind, pct: v * 100, text: pctOf(v, lang, m === 'max_drawdown' ? 1 : undefined) } : null;
  const excl = r.excluded.map((x) => x.name).join(', ');
  const rows: [string, string][] = [
    [t('B12.row.period'), r.as_of ? t('P8.until', { d: longDate(r.as_of, lang) }) : '—'],
    [t('B12.row.prices'), f ? t('P8.days', { n: f.n_obs }) : '—'],
    [t('B12.row.excluded'), excl || t('P8.none')],
  ];
  return {
    title: t(name[m]), sentences: [h('definition'), yours, read], scale,
    method: { words: h('method'), rows, limits: h('limits'), formula: t(`help.${key}.formula` as StringKey) },
  };
}

function Tiles(p: RiskProps & { r: Risk }) {
  const t = useT();
  const large = useLargeFont();
  const { r } = p;
  const [help, setHelp] = useState<Metric | null>(p.initial?.help ?? null);
  const [vs, setVs] = useState(!!p.initial?.varSheet);
  const tiles = (['vol', 'mdd', 'var', 'beta'] as TileKey[]).map((k) => {
    const f = figure(r, METRIC[k]);
    const v = okValue(f);
    const label = t(`P8.${k}` as StringKey);
    if (v === null || (k === 'var' && (f?.value_ref ?? null) === null)) return { k, label, value: null, unit: '', sub: missing(f, r, t) };
    if (k === 'vol') return { k, label, value: pctOf(v, t.lang), unit: '', sub: t('P8.volSub') };
    if (k === 'mdd') return { k, label, value: pctOf(v, t.lang, 1), unit: '', sub: t('P8.mddSub') };
    if (k === 'var') { const a = splitAmount(f?.value_ref ?? 0, p.refCurrency, t.lang, p.hidden); return { k, label, value: a.v, unit: a.unit, sub: t('P8.varSub') }; }
    const own = f?.method_key === 'risk.method.beta_own_benchmark';
    return { k, label, value: betaOf(v, t.lang), unit: '', sub: own ? t('P8.betaSubOwn') : t(`P8.betaSub.${betaWord(v)}` as StringKey) };
  });
  return (
    <View>
      <Txt v="titleSection" accessibilityRole="header" style={{ marginBottom: 12 }}>{t('P8.figures')}</Txt>
      <View style={{ flexDirection: large ? 'column' : 'row', flexWrap: large ? 'nowrap' : 'wrap', gap: ST.layout.gap }}>
        {tiles.map((x) => <StatTile key={x.k} label={x.label} value={x.value} unit={x.unit} sub={x.sub} large={large} onHelp={() => setHelp(METRIC[x.k])} />)}
      </View>
      <Button variant="text" label={t('P8.varMore')} onPress={() => setVs(true)} block={false} style={{ alignSelf: 'flex-start', marginLeft: -12, marginTop: 4 }} />
      <FigureHelp help={help ? helpFor(help, r, p.refCurrency, p.hidden, t) : null} onClose={() => setHelp(null)} initialMethod={p.initial?.method} />
      <Sheet open={vs} title={t('P8.varSheet')} onClose={() => setVs(false)}>
        <View style={{ paddingBottom: 12 }}>
          {(['var95_1d', 'cvar95_1d', 'var95_1m', 'cvar95_1m'] as Metric[]).map((m) => {
            const f = figure(r, m);
            const v = okValue(f);
            const a = v === null || f?.value_ref === null || f?.value_ref === undefined ? null : formatAmount(f.value_ref, p.refCurrency, t.lang, { row: true, hidden: p.hidden });
            const label = t(({ var95_1d: 'P8.var1d', cvar95_1d: 'P8.cvar1d', var95_1m: 'P8.var', cvar95_1m: 'P8.cvar' } as Record<string, StringKey>)[m]);
            return (
              <View key={m} accessible accessibilityLabel={`${label}, ${a ?? t('B7.insufficient')}${v !== null ? `, ${pctOf(v, t.lang)}` : ''}`}
                style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                  <Txt v="body" style={{ flexShrink: 1 }}>{label}</Txt>
                  <HelpButton label={t('B7.helpA11y', { name: label })} onPress={() => { setVs(false); setHelp(m); }} />
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Txt v="amountRow">{a ?? t('B7.insufficient')}</Txt>
                  {v !== null ? <Txt v="caption" tone="secondary">{t('P8.ofInvest', { p: pctOf(v, t.lang) })}</Txt> : null}
                </View>
              </View>
            );
          })}
          <Txt v="caption" tone="secondary" style={{ marginTop: 8 }}>{t('P8.varNote')}</Txt>
        </View>
      </Sheet>
    </View>
  );
}

export function StatTile({ label, value, unit, sub, large, onHelp, colour, icon, wide }: {
  label: string; value: string | null; unit?: string; sub: string; large: boolean; onHelp: () => void;
  colour?: string; icon?: 'trending-up' | 'trending-down' | null; wide?: boolean; a11yValue?: string;
}) {
  const { c } = useTheme();
  const t = useT();
  return (
    <View style={{ width: large || wide ? '100%' : '48%', flexGrow: 1, flexBasis: large || wide ? 'auto' : '40%', borderRadius: T.component.card.radius,
      backgroundColor: c.surface1, padding: ST.tile.padding, gap: ST.tile.stackGap }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Txt accessible accessibilityLabel={`${label}, ${value === null ? t('B7.insufficient') : `${value}${unit ? ' ' + unit : ''}`}, ${sub}`}
          spec={{ size: 13, lineHeight: 18, weight: 500 }} tone="secondary" style={{ flexShrink: 1 }}>{label}</Txt>
        <HelpButton label={t('B7.helpA11y', { name: label })} onPress={onHelp} />
      </View>
      <View style={{ marginTop: ST.tile.valueTopGap }}>
        {value === null
          ? <Txt spec={{ size: 15, lineHeight: 22, weight: 500 }}>{t('B7.insufficient')}</Txt>
          : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {icon && colour ? <IconSafe name={icon} colour={colour} /> : null}
              <Txt spec={{ size: 22, lineHeight: 28, weight: 600, tabular: true }} color={colour}>{value}</Txt>
              {unit ? <Txt spec={{ size: 13, lineHeight: 18, weight: 600 }} tone="secondary" style={{ alignSelf: 'flex-end', marginBottom: 3 }}>{unit}</Txt> : null}
            </View>
          )}
      </View>
      <Txt v="caption" tone="secondary" numberOfLines={large || wide ? undefined : 2} importantForAccessibility="no">{sub}</Txt>
    </View>
  );
}

function IconSafe({ name, colour }: { name: 'trending-up' | 'trending-down'; colour: string }) {
  return <Icon name={name} size={18} color={colour} />;
}

// ── B8 + G1 drawdown ───────────────────────────────────────────────────────
function monthName(d: string, lang: Lang) {
  return (lang === 'fr' ? MONTHS_FR : MONTHS_EN)[Number(d.slice(5, 7)) - 1];
}

function Drawdown({ r, initialTable, initialScrub }: { r: Risk; initialTable?: boolean; initialScrub?: number }) {
  const t = useT();
  const [table, setTable] = useState(!!initialTable);
  const [scrub, setScrub] = useState<number | null>(initialScrub ?? null);
  const dd = r.drawdown;
  const dp = deepest(dd);
  // depth from the figure (full daily series); the drawn series is thinned to ≤ 260 points
  const depth = okValue(figure(r, 'max_drawdown')) ?? dp?.v ?? 0;
  const summary = dd.length < 2 ? t('P8.dd.insufficient')
    : !dp || Math.round(depth * 1000) === 0 ? t('P8.dd.none')
    : t('P8.dd.sum', { v: pctOf(Math.abs(depth), t.lang, 1), m: monthName(dp.d, t.lang) });
  const shown = scrub !== null ? dd[scrub] : null;
  return (
    <View>
      <Txt v="titleSection" accessibilityRole="header">{t('P8.dd.title')}</Txt>
      <Txt v="caption" tone="secondary" style={{ marginTop: FR.summary.gapTop }}>{summary}</Txt>
      <View style={{ minHeight: 18, marginTop: 2 }} accessibilityLiveRegion="polite">
        {shown ? <Txt v="caption" tone="secondary">{`${longDate(shown[0], t.lang)} : ${pctOf(shown[1], t.lang)}`}</Txt> : null}
      </View>
      {dd.length >= 2 ? (
        <View style={{ marginTop: FR.chartGapTop - 8, marginHorizontal: -T.layout.screenMargin }} accessible accessibilityRole="image" accessibilityLabel={summary}>
          <DrawdownChart dd={dd} active={scrub} onScrub={setScrub} />
        </View>
      ) : null}
      {dd.length >= 2 ? (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: FR.controlsGapTop }}>
          <Button variant="text" size="small" label={t('G3.table')} onPress={() => setTable(true)} style={{ marginRight: -12 }} />
        </View>
      ) : null}
      <TableSheet open={table} title={t('P8.dd.title')} onClose={() => setTable(false)}>
        <TableRow head cells={[t('P6.col.date'), t('P8.dd.col')]} />
        {[...dd].reverse().map(([d, v]) => <TableRow key={d} cells={[longDate(d, t.lang), pctOf(v, t.lang, 1)]} />)}
      </TableSheet>
    </View>
  );
}

export function DrawdownChart({ dd, active, onScrub }: { dd: [string, number][]; active: number | null; onScrub: (i: number | null) => void }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const [w, setW] = useState(360);
  const id = 'dd' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const plotW = Math.max(40, w - B.marginLeft - B.rightGutter);
  const min = Math.min(...dd.map((x) => x[1]), 0);
  const ticks = ddTicks(min);
  const lo = Math.min(min, ticks[ticks.length - 1]);
  const top = 8, bottom = 8;
  const y = (v: number) => top + (lo === 0 ? 0 : (v / lo) * (DD_H - top - bottom));
  const pts = useMemo(() => dd.map((x, i) => [xAt(i, dd.length, plotW), y(x[1])] as [number, number]), [dd, plotW, lo]); // eslint-disable-line react-hooks/exhaustive-deps
  const line = monotonePath(pts);
  const area = `${line}L${plotW},${y(0)}L0,${y(0)}Z`;
  const a0 = T.chart.line.area.alphaTop[scheme];
  const stops = Array.from({ length: T.chart.line.area.stops }, (_, i) => i / (T.chart.line.area.stops - 1));
  const times = timeTicks(dd.length);
  const idxAt = (x: number) => Math.max(0, Math.min(dd.length - 1, Math.round(((x - B.marginLeft) / plotW) * (dd.length - 1))));
  const onTouch = (e: GestureResponderEvent) => onScrub(idxAt(e.nativeEvent.locationX));
  const ax = active !== null ? pts[active] : null;
  const label = (v: number) => (v === 0 ? `0${t.lang === 'fr' ? ' ' : ''}%` : pctOf(v, t.lang, 0));
  const short = (d: string) => (t.lang === 'fr' ? SHORT_FR : SHORT_EN)[Number(d.slice(5, 7)) - 1];
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => true}
      onResponderGrant={onTouch} onResponderMove={onTouch} onResponderRelease={() => onScrub(null)} onResponderTerminate={() => onScrub(null)}>
      <Svg width={w} height={DD_H + LABEL_H}>
        <Defs>
          {/* loss tint, strongest at the bottom of the fall (area hangs below zero) */}
          <LinearGradient id={id} x1="0" y1="1" x2="0" y2="0">
            {stops.map((x) => <Stop key={x} offset={x} stopColor={c.loss} stopOpacity={a0 * Math.pow(1 - x, 1.8)} />)}
          </LinearGradient>
        </Defs>
        <Line x1={B.marginLeft} x2={B.marginLeft + plotW} y1={y(0)} y2={y(0)} stroke={c.text.secondary} strokeOpacity={0.4} strokeWidth={1} />
        <Path d={area} fill={`url(#${id})`} transform={`translate(${B.marginLeft},0)`} />
        <Path d={line} stroke={c.loss} strokeWidth={T.chart.line.width} fill="none" strokeLinecap="round" strokeLinejoin="round" transform={`translate(${B.marginLeft},0)`} />
        {ax ? (
          <>
            <Line x1={B.marginLeft + ax[0]} x2={B.marginLeft + ax[0]} y1={0} y2={DD_H} stroke={c.text.secondary} strokeOpacity={B.scrub.line.opacity} strokeWidth={1} />
            <Circle cx={B.marginLeft + ax[0]} cy={ax[1]} r={B.scrub.point.size / 2} fill={c.loss} stroke={c.bg} strokeWidth={B.scrub.point.ring} />
          </>
        ) : null}
      </Svg>
      {ticks.map((v) => (
        <Txt key={v} spec={{ size: 11, lineHeight: 14, weight: 400, tabular: true }} tone="secondary" fixed
          style={{ position: 'absolute', left: B.marginLeft + plotW + 8, top: Math.max(0, Math.min(DD_H - 14, y(v) - 7)) }}>{label(v)}</Txt>
      ))}
      {times.map((i, k) => (
        <Txt key={i} spec={{ size: 11, lineHeight: 14, weight: 400 }} tone="secondary" fixed numberOfLines={1}
          style={{ position: 'absolute', top: DD_H + 4, width: 60, textAlign: k === 0 ? 'left' : k === times.length - 1 ? 'right' : 'center',
            left: B.marginLeft + Math.max(0, Math.min(plotW - 60, pts[i][0] - (k === 0 ? 0 : k === times.length - 1 ? 60 : 30))) }}>
          {short(dd[i][0])}
        </Txt>
      ))}
    </View>
  );
}

// ── Concentration ──────────────────────────────────────────────────────────
function Concentration(p: RiskProps & { r: Risk }) {
  const t = useT();
  const toast = useToast();
  const { r } = p;
  const c = r.concentration;
  const [help, setHelp] = useState(false);
  const [text, setText] = useState<string | null>(p.initial?.threshold ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = text !== null;
  const save = async () => {
    const n = validThreshold(text ?? '');
    if (n === null) { setErr(t('P8.th.range', { a: THRESHOLD_MIN, b: THRESHOLD_MAX })); return; }
    setBusy(true);
    const res = await p.onSetThreshold(n);
    setBusy(false);
    if (res === 'ok') { setText(null); setErr(null); toast.show({ kind: 'success', text: t('P8.th.saved') }); }
    else setErr(res === 'offline' ? t('P8.th.offline') : t('P8.th.error'));
  };
  const b = c.breaches;
  const all = b.length > 0 && b.reduce((s, x) => s + x.share, 0) >= 0.999;
  const first = b[0];
  const helpC: HelpContent = {
    title: t('P8.conc'),
    sentences: [t('help.concentration.definition'),
      first ? t('help.concentration.yours', { a: first.name, v: pctOf(first.share, t.lang, 0).replace(/\s?%$/, ''), s: c.threshold_pct }) : t('P8.conc.yoursNone', { s: c.threshold_pct }),
      t('help.concentration.read')],
    method: { words: t('help.concentration.method'), rows: [[t('P8.th.title'), `${c.threshold_pct} %`]], limits: t('help.concentration.limits'), past: false },
  };
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 160 }}>
          <Txt v="titleSection" accessibilityRole="header">{t('P8.conc')}</Txt>
          <HelpButton label={t('B7.helpA11y', { name: t('P8.conc') })} onPress={() => setHelp(true)} />
        </View>
        <Button variant="text" size="small" label={t('P8.th.edit')} onPress={() => { setErr(null); setText(String(c.threshold_pct)); }} style={{ marginRight: -12 }} />
      </View>
      {b.length ? (
        <ListCard inset="none" style={{ marginTop: 12 }}>
          {b.map((x) => (
            <HoldingRow key={x.key} title={x.name} sub={t('P8.th.sub', { s: c.threshold_pct })} value={pctOf(x.share, t.lang, 0)}
              under={<Tag label={t('P8.above')} tone="loss" />} a11y={t('P8.breachA11y', { name: x.name, p: pctOf(x.share, t.lang, 0), s: c.threshold_pct })} />
          ))}
        </ListCard>
      ) : null}
      <Txt v="caption" tone="secondary" style={{ marginTop: b.length ? 8 : 4 }}>
        {!b.length ? t('P8.conc.none', { s: c.threshold_pct }) : all ? t('P8.conc.all') : t('P8.conc.others')}
      </Txt>
      <FigureHelp help={help ? helpC : null} onClose={() => setHelp(false)} />
      <ThresholdSheet open={open} text={text ?? ''} err={err} busy={busy} onClose={() => { setText(null); setErr(null); }}
        onSave={() => void save()} onType={(d) => { setErr(null); setText((x) => typeThreshold(x ?? '', d)); }} onClear={() => setText('')} />
    </View>
  );
}

/** C9 threshold sheet with the C4 keypad (P8 Concentration, S7 Seuil de concentration). */
export function ThresholdSheet({ open, text, err, busy, onClose, onSave, onType, onClear }: {
  open: boolean; text: string; err: string | null; busy: boolean; onClose: () => void; onSave: () => void;
  onType: (d: string) => void; onClear: () => void;
}) {
  const t = useT();
  return (
    <Sheet open={open} size="tall" title={t('P8.th.title')} onClose={onClose}
      footer={<Button label={t('TR.save')} onPress={onSave} loading={busy} block />}>
      <Txt v="body" tone="secondary">{t('P8.th.text')}</Txt>
      <View accessible accessibilityLabel={`${t('P8.th.title')}, ${text || '0'} %`} style={{ alignItems: 'center', marginTop: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
          <Txt spec={{ size: 40, lineHeight: 48, weight: 600, tabular: true }}>{text || '0'}</Txt>
          <Txt spec={{ size: 22, lineHeight: 36, weight: 600 }} tone="secondary">%</Txt>
        </View>
        <Txt v="caption" tone={err ? undefined : 'secondary'} style={{ marginTop: 4, minHeight: 18 }}>
          {err ?? t('P8.th.range', { a: THRESHOLD_MIN, b: THRESHOLD_MAX })}
        </Txt>
      </View>
      <View style={{ marginTop: 12, marginBottom: 8 }}>
        <Keypad variant="amount" onDigit={onType} onDelete={() => onType('del')} onClear={onClear} />
      </View>
    </Sheet>
  );
}

// ── Exposition: chips + B11 list without donut ─────────────────────────────
function expName(axis: ExpAxis, key: string, t: Tr): string {
  if (axis === 'class' && (key === 'cash' || key === 'momo')) return t(`P8.exp.${key}` as StringKey);
  return keyName(axis, key, t);
}

function Exposure(p: RiskProps & { r: Risk }) {
  const t = useT();
  const [axis, setAxis] = useState<ExpAxis>(p.initial?.axis ?? 'currency');
  const rows = exposureRows(p.r, axis);
  if (!exposureRows(p.r, 'class').length) return null;
  const top = rows[0];
  const name = top ? expName(axis, top.key, t) : '';
  const pct = top ? pctOf(top.share, t.lang, 0) : '';
  const summary = !top ? '' : axis === 'currency' ? t('P8.exp.sum.currency', { p: pct, k: name })
    : axis === 'country' ? t('P8.exp.sum.country', { p: pct, k: name }) : t('P8.exp.sum.class', { p: pct, k: name.toLowerCase() });
  return (
    <View>
      <Txt v="titleSection" accessibilityRole="header">{t('P8.exp')}</Txt>
      <Txt v="caption" tone="secondary" style={{ marginTop: FR.summary.gapTop }}>{summary}</Txt>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: FR.selector.gapTop }} accessibilityRole="radiogroup">
        {(['class', 'currency', 'country'] as ExpAxis[]).map((a) => (
          <Chip key={a} label={t(`G4.chip.${a}` as StringKey)} selected={axis === a} onPress={() => setAxis(a)} />
        ))}
      </View>
      <ListCard inset="none" style={{ marginTop: 12 }}>
        {rows.map((x) => (
          <AllocRow key={x.key} name={expName(axis, x.key, t)} share={pctOf(x.share, t.lang)}
            amount={formatAmount(x.value_ref, p.refCurrency, t.lang, { row: true, hidden: p.hidden })} />
        ))}
      </ListCard>
      <Txt v="caption" tone="secondary" style={{ marginTop: 8 }}>{t('P8.exp.scope')}</Txt>
    </View>
  );
}

// ── Hors calcul de risque (B10 excluded variant) ───────────────────────────
function ExcludedList(p: RiskProps & { r: Risk }) {
  const t = useT();
  return (
    <View>
      <Txt v="titleSection" accessibilityRole="header">{t('P8.excl')}</Txt>
      <ListCard inset="none" style={{ marginTop: 12 }}>
        {p.r.excluded.map((x) => {
          const v = x.value_ref === null ? '—' : formatAmount(x.value_ref, p.refCurrency, t.lang, { row: true, hidden: p.hidden });
          const why = t(`P8.excl.${x.reason}` as StringKey);
          return <HoldingRow key={x.key} title={x.name} sub={why} value={v} under={null} a11y={`${x.name}, ${why}, ${v}`} />;
        })}
      </ListCard>
    </View>
  );
}

function RiskSkeleton() {
  return (
    <View importantForAccessibility="no-hide-descendants">
      <SkeletonBar width={140} height={16} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 12 }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={{ flexBasis: '40%', flexGrow: 1, gap: 8, padding: 16 }}>
            <SkeletonBar width={80} height={12} /><SkeletonBar width={64} height={20} /><SkeletonBar width={110} height={12} />
          </View>
        ))}
      </View>
      <View style={{ marginTop: 32 }}><SkeletonBar width={200} height={16} /></View>
      <View style={{ marginTop: 16 }}><SkeletonBar width="100%" height={DD_H} radius={12} /></View>
    </View>
  );
}
