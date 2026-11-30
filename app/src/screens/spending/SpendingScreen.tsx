/**
 * S5 Dépenses (screens/s5-spending.md), Aperçu (D1) + Flux (D2) + Budgets (D3,
 * B7.5, ./Budgets.tsx). Pure view: data in props.
 *  - frame: large title + eye, C8 state banner, C12 section pills, ONE B8
 *    month pill shared by the sections (→ C9 month list);
 *  - Aperçu: C8 info banner "N opérations à classer" (tag icon), hero = the
 *    G3 frame's value line (scrub turns it into the category), G3, B7 tiles,
 *    "Catégories et règles" row → D4;
 *  - Flux: B8 frame "Flux du mois" + G5 (lists at ≥ 150 % font).
 */
import { useEffect, useMemo, useState } from 'react';
import { Animated, RefreshControl, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import {
  Banner, Button, EmptyState, Icon, IconButton, ListCard, ListRow, ND, SkeletonBar, Txt, useLargeFont, useReducedMotion,
} from '../../ui';
import { TAB_BAR_CLEARANCE, type ScrollRef } from '../../ui/TabBar';
import { useT } from '../../i18n';
import { formatAmount, formatAmountShort, formatShare } from '../../lib/format';
import type { Freshness } from '../../lib/home';
import type { Tree } from '../../lib/categories';
import {
  barRows, buildFlows, capitalise, deMonth, monthName, topShare, ymAdd, type FlowNode, type Spending, type Ym,
} from '../../lib/spending';
import { StateBanner } from '../home/HomeScreen';
import { Bars, BarsLegend, ExpandButton, type BarView } from './Bars';
import { FlowLists, Sankey } from './Sankey';
import { StatTiles, StatTilesSkeleton } from './StatTiles';
import { BudgetsSection } from './Budgets';
import type { BudgetView } from '../../lib/budgets';
import {
  FrameControls, Freshness as FreshLine, InsufficientBox, SplitAmount, inSentence, signedPct, MonthPill, MonthSheet, SectionPills, TableRow, TableSheet, freshnessText,
  useSpendChange, type Section,
} from './Pieces';

const M = T.layout.screenMargin;
const B1 = T.block.networthHeader;
const FR = T.block.chartFrame;

export type SpendingScreenProps = {
  spending: Spending | null;
  loading: boolean;
  months: Ym[];
  month: Ym;
  onMonth: (m: Ym) => void;
  section: Section;
  onSection: (s: Section) => void;
  tree: Tree;
  rulesCount: number;
  currency: string;
  hidden: boolean;
  tz: string;
  now: number;
  state: Freshness;
  fetchedAt: number | null;
  onEye: () => void;
  onRetry: () => void;
  /** C8 "Classer": A2 filtered on the uncategorised operations. */
  onSort: () => void;
  onRules: () => void;
  /** D3 rows for the chosen month (null while loading). */
  budgets: BudgetView | null;
  budgetPending?: Set<string>;
  onCreateBudget: () => void;
  onOpenBudget: (id: string) => void;
  onAddIncome: () => void;
  onPull?: () => void;
  pulling?: boolean;
  scrollRef?: ScrollRef;
};

export function SpendingScreen({ scrollRef, ...p }: SpendingScreenProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [monthOpen, setMonthOpen] = useState(false);
  const thisYear = new Date(p.now).getUTCFullYear();
  const fade = useState(() => new Animated.Value(1))[0];
  useEffect(() => {
    if (reduced) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: T.motion.duration.quick, useNativeDriver: ND }).start();
  }, [p.section, fade, reduced]);
  return (
    <ScrollView ref={scrollRef} style={{ flex: 1, backgroundColor: c.bg }} showsVerticalScrollIndicator={false}
      refreshControl={p.onPull ? <RefreshControl refreshing={!!p.pulling} onRefresh={p.onPull} tintColor={c.brand.text} colors={[c.brand.text]} progressBackgroundColor={c.surface2} progressViewOffset={insets.top} /> : undefined}
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }}>
      <View style={{ minHeight: T.component.navigation.header.height, flexDirection: 'row', alignItems: 'center', paddingLeft: M, paddingRight: 12, gap: 8 }}>
        <Txt v="titleScreen" accessibilityRole="header" style={{ flex: 1 }}>{t('S5.title')}</Txt>
        <IconButton icon={p.hidden ? 'eye-off' : 'eye'} a11yLabel={p.hidden ? t('eye.show') : t('eye.hide')} onPress={p.onEye} />
      </View>
      <StateBanner state={p.state} fetchedAt={p.fetchedAt} now={p.now} tz={p.tz} lang={t.lang} onRetry={p.onRetry} />
      <View style={{ marginTop: 16 }}><SectionPills value={p.section} onChange={p.onSection} /></View>
      <View style={{ paddingHorizontal: M, marginTop: 16 }}>
        <MonthPill month={p.month} thisYear={thisYear} onPress={() => setMonthOpen(true)} />
      </View>
      <Animated.View style={{ opacity: fade, paddingHorizontal: M, marginTop: 16 }}>
        {p.section === 'budgets' ? <BudgetsSection view={p.loading && !p.spending ? null : p.budgets} pendingIds={p.budgetPending} tree={p.tree}
            currency={p.currency} hidden={p.hidden} onCreate={p.onCreateBudget} onOpen={p.onOpenBudget} />
          : p.loading && !p.spending ? <OverviewSkeleton />
          : !p.spending || p.spending.ops === 0 ? <EmptyMonth />
          : p.section === 'overview' ? <Overview key={p.spending.month} {...p} s={p.spending} thisYear={thisYear} />
          : <Flux key={p.spending.month} {...p} s={p.spending} thisYear={thisYear} />}
      </Animated.View>
      <MonthSheet open={monthOpen} months={p.months} value={p.month} thisYear={thisYear} onPick={p.onMonth} onClose={() => setMonthOpen(false)} />
    </ScrollView>
  );
}

function EmptyMonth() {
  const t = useT();
  return <EmptyState title={t('S5.empty.title')} text={t('S5.empty.text')} />;
}

type BodyProps = Omit<SpendingScreenProps, 'scrollRef'> & { s: Spending; thisYear: number };

// ── Aperçu (D1) ─────────────────────────────────────────────────────────────
function Overview(p: BodyProps) {
  const { c } = useTheme();
  const t = useT();
  const large = useLargeFont();
  const change = useSpendChange();
  const [expanded, setExpanded] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const s = p.s;
  const mName = monthName(p.month, t.lang);
  const prevName = monthName(ymAdd(p.month, -1), t.lang);
  const prevOn = s.prev_spent !== null;
  const { rows: raw, total, collapsible } = barRows(s, expanded);
  const rows: BarView[] = raw.map((r) => {
    const name = r.id === '__others' ? t('G3.other') : p.tree.name(r.id) ?? t('G3.other');
    const prevAmt = formatAmount(r.prev, p.currency, t.lang, { hidden: p.hidden });
    const ch = change(r.change, t.lang);
    const a11yChange = !prevOn ? undefined : r.change === null ? t('G3.noPrev', { month: prevName })
      : ch.dir > 0 ? t('G3.up', { p: formatShare(Math.abs(r.change), t.lang), month: prevName, prev: prevAmt })
      : ch.dir < 0 ? t('G3.down', { p: formatShare(Math.abs(r.change), t.lang), month: prevName, prev: prevAmt })
      : t('G3.flat', { month: prevName });
    return { ...r, name, badge: r.id === '__others' ? 'Autres' : p.tree.badge(r.id), a11yChange };
  });
  const cur = sel !== null ? rows[sel] : null;

  // hero = the G3 frame's value line
  const heroLabel = cur ? t('S5.heroCat', { cat: cur.name, month: mName }) : t('S5.heroSpent', { month: mName });
  const value = cur ? cur.spent : s.spent;
  const full = formatAmount(value, p.currency, t.lang, { hidden: p.hidden });
  const amount = !p.hidden && full.length > (large ? 11 : 16) ? formatAmountShort(value, p.currency, t.lang) : full;
  const share = topShare(s);
  const nameOf = (id: string) => p.tree.name(id) ?? '';
  const sentence = share
    ? t('S5.heroShare', { a: capitalise(inSentence(share.a, nameOf(share.a), t.lang)), b: inSentence(share.b, nameOf(share.b), t.lang), p: formatShare(share.pct, t.lang) })
    : s.by_category[0] ? t('S5.heroOne', { a: inSentence(s.by_category[0].category_id, nameOf(s.by_category[0].category_id), t.lang) }) : '';
  const ch = cur ? change(cur.change, t.lang) : null;
  const step = (d: number) => setSel((i) => (i === null ? (d > 0 ? 0 : rows.length - 1) : (i + d + rows.length) % rows.length));
  const fresh = freshnessText(s.closed, p.fetchedAt, p.tz, t.lang, t);
  const uncat = s.uncategorised_count;

  return (
    <View>
      {uncat > 0 && !s.closed ? (
        <View style={{ marginBottom: 16 }}>
          <Banner kind="info" icon="tag" text={t(uncat === 1 ? 'S5.uncat1' : 'S5.uncat', { n: uncat })} action={{ label: t('S5.uncatAction'), onPress: p.onSort }} />
        </View>
      ) : null}
      <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${heroLabel}, ${p.hidden ? '•••' : full}${cur ? '' : `, ${sentence}`}`}>
        <Txt spec={B1.label} tone="secondary">{heroLabel}</Txt>
        <View style={{ marginTop: 4 }}><SplitAmount text={amount} kind="hero" large={large} /></View>
        {cur && prevOn ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2, flexWrap: 'wrap' }}>
            {ch?.icon ? <Icon name={ch.icon} size={16} color={ch.colour} /> : null}
            <Txt spec={{ size: 13, lineHeight: 18, weight: 500 }} color={cur.change === null ? c.text.secondary : ch?.colour}>
              {cur.change === null ? t('S5.nothingPrev', { month: prevName }) : t('S5.vsPrev', { p: signedPct(cur.change, t.lang), month: prevName })}
            </Txt>
          </View>
        ) : (
          <Txt v="caption" tone="secondary" style={{ marginTop: 2 }} numberOfLines={large ? undefined : 2}>{cur ? ' ' : sentence}</Txt>
        )}
      </View>
      <BarsLegend now={capitalise(mName)} prev={prevOn ? t('G3.legendPrev', { de: deMonth(prevName), month: capitalise(prevName) }) : null} />
      <Bars rows={rows} currency={p.currency} hidden={p.hidden} prevOn={prevOn} selected={sel} onScrub={setSel} month={s.month} />
      {collapsible ? <ExpandButton expanded={expanded} total={total} onPress={() => { setSel(null); setExpanded((e) => !e); }} /> : null}
      <FrameControls onPrev={() => step(-1)} onNext={() => step(1)} onTable={() => setTable(true)} prevLabel={t('G3.prev')} nextLabel={t('G3.next')} />
      <FreshLine text={fresh} />
      <View style={{ marginTop: FR.betweenFrames }}>
        <StatTiles s={s} currency={p.currency} hidden={p.hidden} prevMonth={prevName} />
      </View>
      <View style={{ marginTop: FR.betweenFrames }}>
        <ListCard>
          <ListRow title={t('S5.rulesRow')} onPress={p.onRules}
            subtitle={t(p.rulesCount === 1 ? 'S5.rulesSub1' : 'S5.rulesSub', { n: p.tree.roots().length, r: p.rulesCount })}
            leading={<View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.surface3, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="tags" size={20} color={c.text.secondary} /></View>} />
        </ListCard>
      </View>
      <TableSheet open={table} title={t('G3.title')} onClose={() => setTable(false)}>
        <TableRow head cells={[t('G3.col.cat'), capitalise(mName), ...(prevOn ? [capitalise(prevName)] : []), t('G3.col.change')]} />
        {barRows(s, true).rows.map((r) => {
          const x = change(r.change, t.lang);
          return (
            <TableRow key={r.id}
              cells={[p.tree.name(r.id) ?? '', formatAmount(r.spent, p.currency, t.lang, { row: true, hidden: p.hidden }),
                ...(prevOn ? [formatAmount(r.prev, p.currency, t.lang, { row: true, hidden: p.hidden })] : []),
                <Txt key="c" spec={{ size: 13, lineHeight: 18, weight: 600, tabular: true }} color={x.colour} align="right">{x.text ?? '—'}</Txt>]} />
          );
        })}
      </TableSheet>
    </View>
  );
}

// ── Flux (D2) ───────────────────────────────────────────────────────────────
function Flux(p: BodyProps) {
  const t = useT();
  const large = useLargeFont();
  const { width: winW } = useWindowDimensions();
  const [sel, setSel] = useState<number | null>(null);
  const [chart, setChart] = useState(false);
  const [table, setTable] = useState(false);
  const s = p.s;
  const flows = useMemo(() => buildFlows(s), [s]);
  const names = (n: FlowNode) => {
    if (n.id === '__savings' || n.id === '__fromSavings') return { name: t('G5.savings'), badge: 'Épargne' };
    if (n.id === '__others') return { name: t('G3.other'), badge: 'Autres' };
    if (n.id === '__otherIncome') return { name: t('G5.otherIncome'), badge: 'Revenus' };
    if (n.id === 'income.business') return { name: t('G5.business'), badge: 'Revenus' };
    return { name: p.tree.name(n.id) ?? t('G3.other'), badge: p.tree.badge(n.id) };
  };
  const all = [...flows.sources, ...flows.uses];
  const cur = sel !== null ? all[sel] : null;
  const money = (m: number) => formatAmount(m, p.currency, t.lang, { row: true, hidden: p.hidden });
  const pctOf = (m: number) => formatShare(s.income > 0 ? (m / s.income) * 100 : 0, t.lang);
  const noIncome = s.income <= 0;
  const summary = noIncome ? t('G5.noIncome')
    : p.hidden ? t('G5.summaryHidden', { p: pctOf(s.spent) })
    : flows.overspend > 0 ? t('G5.summaryOver', { gap: money(flows.overspend) })
    : t('G5.summary', { income: money(s.income), spent: money(s.spent), saved: money(s.income - s.spent) });
  const value = cur ? cur.amount : flows.overspend > 0 || noIncome ? s.spent : s.income;
  const changeLine = cur ? t('G5.share', { name: names(cur).name, p: pctOf(cur.amount) })
    : flows.overspend > 0 || noIncome ? t('G5.spentLine') : t('G5.incomeLine');
  const step = (d: number) => setSel((i) => (i === null ? (d > 0 ? 0 : all.length - 1) : (i + d + all.length) % all.length));
  const width = Math.min(winW, 480) - 2 * M;
  const fresh = freshnessText(s.closed, p.fetchedAt, p.tz, t.lang, t);
  return (
    <View>
      <Txt v="titleSection" accessibilityRole="header">{t('G5.title')}</Txt>
      <Txt v="caption" tone="secondary" style={{ marginTop: FR.summary.gapTop }} numberOfLines={large ? undefined : 2}>{summary}</Txt>
      <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${p.hidden ? '•••' : formatAmount(value, p.currency, t.lang)}, ${changeLine}`}>
        <View style={{ marginTop: FR.value.gapTop }}><SplitAmount text={formatAmount(value, p.currency, t.lang, { hidden: p.hidden })} kind="large" /></View>
        <Txt spec={{ size: 13, lineHeight: 18, weight: 400 }} tone="secondary" style={{ marginTop: FR.change.gapTop }}>{changeLine}</Txt>
      </View>
      <View style={{ marginTop: FR.selector.gapTop }}>
        {noIncome ? (
          <InsufficientBox reason={t('G5.noIncome')}>
            <Button variant="text" label={t('S5.addIncome')} onPress={p.onAddIncome} style={{ alignSelf: 'center' }} />
          </InsufficientBox>
        ) : large && !chart ? (
          <FlowLists flows={flows} names={names} currency={p.currency} hidden={p.hidden} onShowChart={() => setChart(true)} />
        ) : (
          <Sankey key={s.month} flows={flows} names={names} currency={p.currency} hidden={p.hidden} selected={sel} onSelect={setSel} width={width} />
        )}
      </View>
      <FrameControls onPrev={() => step(-1)} onNext={() => step(1)} onTable={() => setTable(true)} prevLabel={t('G5.prev')} nextLabel={t('G5.next')} disabled={noIncome} />
      <FreshLine text={fresh} />
      <TableSheet open={table} title={t('G5.title')} onClose={() => setTable(false)}>
        {flows.sources.length ? (
          <>
            <Txt spec={{ size: 15, lineHeight: 22, weight: 600 }} style={{ marginTop: 4 }}>{t('G5.from')}</Txt>
            <TableRow head cells={['', capitalise(monthName(p.month, t.lang)), t('G5.col.share')]} />
            {flows.sources.map((n, i) => <TableRow key={`s${i}`} cells={[names(n).name, money(n.amount), s.income > 0 ? pctOf(n.amount) : '—']} />)}
          </>
        ) : null}
        <Txt spec={{ size: 15, lineHeight: 22, weight: 600 }} style={{ marginTop: 16 }}>{t('G5.to')}</Txt>
        <TableRow head cells={['', capitalise(monthName(p.month, t.lang)), t('G5.col.share')]} />
        {flows.uses.map((n, i) => <TableRow key={`u${i}`} cells={[names(n).name, money(n.amount), s.income > 0 ? pctOf(n.amount) : '—']} />)}
      </TableSheet>
    </View>
  );
}

function OverviewSkeleton() {
  return (
    <View accessibilityLabel="…">
      <SkeletonBar width={140} height={14} />
      <View style={{ marginTop: 10 }}><SkeletonBar width={220} height={T.component.skeleton.bars.heights.hero} /></View>
      <View style={{ marginTop: 10 }}><SkeletonBar width={260} height={12} /></View>
      <View style={{ marginTop: 20, gap: 16 }}>
        {[0.9, 0.7, 0.55, 0.4, 0.3, 0.2].map((w, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 32 }}>
            <SkeletonBar width={24} height={24} radius={12} />
            <SkeletonBar width={84} height={12} />
            <View style={{ flex: 1 }}><SkeletonBar width={`${w * 100}%`} height={16} /></View>
          </View>
        ))}
      </View>
      <View style={{ marginTop: 32 }}><StatTilesSkeleton /></View>
    </View>
  );
}

