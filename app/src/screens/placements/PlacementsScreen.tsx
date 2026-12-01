/**
 * S4 Placements frame (screens/s4-placements.md) + P7 Marchés (B7.6). Pure
 * view: data in props.
 *  - frame: large title, eye + `plus` (C9 short sheet), C8 state banner,
 *    C12 pills Portefeuille · Marchés · Risque · Performance (D5), content
 *    cross-fades; Portefeuille is P1 (B8.1, ./Portfolio); Risque is P8 and
 *    Performance P9 (B8.4, ./Risk, ./Performance);
 *  - Marchés: freshness sentence on top, one B9 list card per group
 *    (Indices, Métaux, Agriculture, Devises, Énergie, Crypto), sources line.
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import {
  FailedState, IconButton, ListCard, ND, Sheet, SheetOption, SkeletonBar, Sparkline, Txt, useLargeFont, useReducedMotion,
} from '../../ui';
import { TAB_BAR_CLEARANCE, type ScrollRef } from '../../ui/TabBar';
import { useT } from '../../i18n';
import { formatDate, formatTime } from '../../lib/format';
import type { Freshness } from '../../lib/home';
import {
  attributionKeys, changeText, formatPrice, latestAsOf, orderedGroups, quoteDir, spokenPrice, subtitle, type Markets, type Quote,
} from '../../lib/markets';
import { StateBanner } from '../home/HomeScreen';
import { SectionPills } from '../spending/Pieces';
import { PortfolioSection } from './Portfolio';
import { RiskSection, type RiskInitial } from './Risk';
import { PerformanceSection, type PerfInitial } from './Performance';
import type { Performance, Period, Risk } from '../../lib/risk';
import type { CustomRange, CustomState } from '../../state/risk';
import type { Debt, Portfolio, Position, RealEstate } from '../../lib/portfolio';
import sharedFr from '../../i18n/shared.fr.json';
import sharedEn from '../../i18n/shared.en.json';

const M = T.layout.screenMargin;
const QR = T.block.quoteRow.row;
const SC = T.screen.placements;

const noop = () => {};

export type PSection = 'portfolio' | 'markets' | 'risk' | 'performance';
export const P_SECTIONS: readonly PSection[] = ['portfolio', 'markets', 'risk', 'performance'];
export type AddKind = 'trade' | 'realEstate' | 'debt';

export type PlacementsScreenProps = {
  section: PSection;
  onSection: (s: PSection) => void;
  markets: Markets | null;
  marketsLoading: boolean;
  portfolio?: Portfolio | null;
  portfolioLoading?: boolean;
  onPosition?: (x: Position) => void;
  onRealEstate?: (x: RealEstate) => void;
  onDebt?: (x: Debt) => void;
  /** P3 trades waiting in the outbox (instrument ids) and a refused one (B18 §2). */
  pendingTrades?: Set<string>;
  onRejectedTrade?: () => void;
  /** P8 Risque (B8.4) */
  risk?: Risk | null;
  riskLoading?: boolean;
  onSetThreshold?: (pct: number) => Promise<'ok' | 'offline' | 'error'>;
  riskInitial?: RiskInitial;
  /** P9 Performance (B8.4) */
  perf?: Performance | null;
  perfLoading?: boolean;
  period?: Period;
  custom?: CustomRange | null;
  customState?: CustomState;
  onPeriod?: (p: Period, custom?: CustomRange) => void;
  perfInitial?: PerfInitial;
  /** reference currency (server totals) and the user's local day (custom period max) */
  refCurrency?: string;
  today?: string;
  /** Banner state of the frame (Home data + markets call). */
  state: Freshness;
  fetchedAt: number | null;
  tz: string;
  now: number;
  hidden: boolean;
  onEye: () => void;
  onRetry: () => void;
  onAdd: (k: AddKind) => void;
  onQuote: (q: Quote) => void;
  onPull?: () => void;
  pulling?: boolean;
  scrollRef?: ScrollRef;
};

export function PlacementsScreen({ scrollRef, ...p }: PlacementsScreenProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const large = useLargeFont();
  const [addOpen, setAddOpen] = useState(false);
  const local: ScrollRef = useRef(null);
  const sv = scrollRef ?? local;
  const [bodyY, setBodyY] = useState(0);
  const fade = useState(() => new Animated.Value(1))[0];
  useEffect(() => {
    if (reduced) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: T.motion.duration.quick, useNativeDriver: ND }).start();
  }, [p.section, fade, reduced]);
  const add = (k: AddKind) => { setAddOpen(false); p.onAdd(k); };
  return (
    <ScrollView ref={sv} style={{ flex: 1, backgroundColor: c.bg }} showsVerticalScrollIndicator={false}
      refreshControl={p.onPull ? <RefreshControl refreshing={!!p.pulling} onRefresh={p.onPull} tintColor={c.brand.text} colors={[c.brand.text]} progressBackgroundColor={c.surface2} progressViewOffset={insets.top} /> : undefined}
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }}>
      {/* two header icons: at ≥ 150 % font the title gets its own line under them (it would push "+" off screen) */}
      <View style={{ minHeight: T.component.navigation.header.height, flexDirection: large ? 'column-reverse' : 'row', alignItems: large ? 'stretch' : 'center', paddingLeft: M, paddingRight: 12, gap: 8 }}>
        <Txt v="titleScreen" accessibilityRole="header" style={large ? undefined : { flex: 1 }}>{t('tab.placements')}</Txt>
        <View style={{ flexDirection: 'row', gap: 8, alignSelf: large ? 'flex-end' : 'center' }}>
          <IconButton icon={p.hidden ? 'eye-off' : 'eye'} a11yLabel={p.hidden ? t('eye.show') : t('eye.hide')} onPress={p.onEye} />
          <IconButton icon="plus" a11yLabel={t('S4.add')} onPress={() => setAddOpen(true)} />
        </View>
      </View>
      <StateBanner state={p.state} fetchedAt={p.fetchedAt} now={p.now} tz={p.tz} lang={t.lang} onRetry={p.onRetry} />
      <View style={{ marginTop: 16 }}>
        <SectionPills<PSection> value={p.section} onChange={p.onSection} items={P_SECTIONS} ns="S4.pill" />
      </View>
      <Animated.View onLayout={(e) => setBodyY(e.nativeEvent.layout.y)} style={{ opacity: fade, paddingHorizontal: M, marginTop: SC.pillsGapBelow }}>
        {p.section === 'markets' ? <MarketsSection {...p} />
          : p.section === 'portfolio' ? (
            <PortfolioSection portfolio={p.portfolio ?? null} loading={!!p.portfolioLoading} hidden={p.hidden} tz={p.tz} now={p.now}
              onRetry={p.onRetry} onAddTrade={() => p.onAdd('trade')} onAddRealEstate={() => p.onAdd('realEstate')}
              onPosition={p.onPosition ?? noop} onRealEstate={p.onRealEstate ?? noop} onDebt={p.onDebt ?? noop}
              pendingTrades={p.pendingTrades} onRejectedTrade={p.onRejectedTrade} />
          )
          : p.section === 'risk' ? (
            <RiskSection risk={p.risk ?? null} loading={!!p.riskLoading} hidden={p.hidden} refCurrency={p.refCurrency ?? 'XOF'}
              onRetry={p.onRetry} onAddTrade={() => p.onAdd('trade')} onSetThreshold={p.onSetThreshold ?? (async () => 'error' as const)}
              onScrollTo={(y) => sv.current?.scrollTo({ y: Math.max(0, bodyY + y - 16), animated: !reduced })} initial={p.riskInitial} />
          )
          : (
            <PerformanceSection perf={p.perf ?? null} loading={!!p.perfLoading} period={p.period ?? 'YTD'} custom={p.custom ?? null}
              customState={p.customState ?? 'idle'} onPeriod={p.onPeriod ?? noop} refCurrency={p.refCurrency ?? 'XOF'}
              today={p.today ?? new Date(p.now).toISOString().slice(0, 10)} onRetry={p.onRetry} onAddTrade={() => p.onAdd('trade')} initial={p.perfInitial} />
          )}
      </Animated.View>
      <Sheet open={addOpen} title={t('S4.add')} onClose={() => setAddOpen(false)}>
        <SheetOption label={t('S4.add.trade')} onPress={() => add('trade')} />
        <SheetOption label={t('S4.add.realEstate')} onPress={() => add('realEstate')} />
        <SheetOption label={t('S4.add.debt')} onPress={() => add('debt')} />
      </Sheet>
    </ScrollView>
  );
}

// ── P7 Marchés ──────────────────────────────────────────────────────────────
function MarketsSection(p: Omit<PlacementsScreenProps, 'scrollRef'>) {
  const t = useT();
  const m = p.markets;
  if (!m) {
    if (p.marketsLoading) return <MarketsSkeleton />;
    return <FailedState what={t('P7.what')} onRetry={p.onRetry} />;
  }
  const last = latestAsOf(m);
  const fresh = last
    ? t('P7.fresh', { date: formatDate(new Date(last), p.tz, t.lang), time: formatTime(new Date(last), p.tz) })
    : t('P7.freshNone');
  const attr = (t.lang === 'en' ? sharedEn : sharedFr).attr as Record<string, string>;
  const sources = attributionKeys(m).map((k) => attr[k]).filter(Boolean);
  return (
    <View>
      <Txt v="caption" tone="secondary">{fresh}</Txt>
      {orderedGroups(m).map((g) => (
        <View key={g.key} style={{ marginTop: 24 }}>
          <Txt v="titleSection" accessibilityRole="header">{t(`P7.group.${g.key}` as Parameters<typeof t>[0])}</Txt>
          <ListCard inset="none" style={{ marginTop: 12 }}>
            {g.items.map((q) => <QuoteRow key={q.instrument_id} q={q} now={p.now} tz={p.tz} onPress={() => p.onQuote(q)} />)}
          </ListCard>
        </View>
      ))}
      {sources.length ? (
        <View style={{ marginTop: SC.blockGap }} accessible>
          <Txt v="caption" tone="secondary" weight={600}>{t('P7.sources')}</Txt>
          {sources.map((s) => <Txt key={s} v="caption" tone="secondary" style={{ marginTop: 2 }}>{s}</Txt>)}
        </View>
      ) : null}
    </View>
  );
}

/** B9 row: name (+ special subtitle), G2 56 × 32, price over the 1-month change. 200 %: value under the name. */
export function QuoteRow({ q, now, tz, onPress }: { q: Quote; now: number; tz: string; onPress?: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const large = useLargeFont();
  const dir = quoteDir(q.change_30d_pct);
  const colour = dir > 0 ? c.gain : dir < 0 ? c.loss : c.text.secondary;
  const sub = subtitle(q, now, tz, t.lang);
  const subText = !sub ? null
    : sub.kind === 'proxy' ? t('P7.sub.proxy', { t: sub.ticker, of: sub.of })
    : sub.kind === 'stale' ? t('P7.sub.stale', { date: sub.date })
    : t(`P7.sub.${sub.kind}`);
  const ch = changeText(q, t.lang);
  const tk = sub?.kind === 'proxy' ? sub.ticker : null;
  const pAbs = q.change_30d_pct === null ? '' : changeText({ change_30d_pct: Math.abs(q.change_30d_pct) }, t.lang)?.replace('+', '') ?? '';
  const a11y = t(dir > 0 ? 'P7.a11y.up' : dir < 0 ? 'P7.a11y.down' : 'P7.a11y.flat', {
    name: q.name, proxy: tk ? t('P7.a11y.proxy', { t: tk }) : '', price: spokenPrice(q, t.lang), p: pAbs,
  });
  const value = (
    <View style={{ minWidth: QR.valueMinWidth, alignItems: large ? 'flex-start' : 'flex-end' }}>
      <Txt v="amountRow">{formatPrice(q, t.lang)}</Txt>
      {ch ? <Txt spec={QR.change} color={colour}>{ch}</Txt> : null}
    </View>
  );
  const spark = <Sparkline values={q.spark_30d} flat={dir === 0} />;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y}
      style={({ pressed }) => ({ minHeight: QR.minHeight, paddingHorizontal: QR.paddingX, paddingVertical: 10, justifyContent: 'center', backgroundColor: pressed ? c.surface3 : undefined })}>
      {large ? (
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: QR.gap }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt v="body">{q.name}</Txt>
              {subText ? <Txt v="caption" tone="secondary">{subText}</Txt> : null}
            </View>
            {spark}
          </View>
          {value}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: QR.gap }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt v="body">{q.name}</Txt>
            {subText ? <Txt v="caption" tone="secondary">{subText}</Txt> : null}
          </View>
          {spark}
          {value}
        </View>
      )}
    </Pressable>
  );
}

/** C18 row for B9: no leading slot (B9 has no badge), no sparkline drawn (B9 §4). */
function QuoteSkeletonRow() {
  return (
    <View importantForAccessibility="no-hide-descendants" style={{ minHeight: QR.minHeight, flexDirection: 'row', alignItems: 'center', paddingHorizontal: QR.paddingX, gap: 12 }}>
      <View style={{ flex: 1, gap: 8 }}>
        <SkeletonBar width="60%" />
        <SkeletonBar width="40%" height={10} />
      </View>
      <View style={{ alignItems: 'flex-end', gap: 8 }}>
        <SkeletonBar width={64} />
        <SkeletonBar width={40} height={10} />
      </View>
    </View>
  );
}

function MarketsSkeleton() {
  return (
    <View accessibilityLabel="…">
      <SkeletonBar width={260} height={12} />
      {[4, 3].map((n, gi) => (
        <View key={gi} style={{ marginTop: 24 }}>
          <SkeletonBar width={96} height={16} />
          <ListCard inset="none" style={{ marginTop: 12 }}>
            {Array.from({ length: n }, (_, i) => <QuoteSkeletonRow key={i} />)}
          </ListCard>
        </View>
      ))}
    </View>
  );
}
