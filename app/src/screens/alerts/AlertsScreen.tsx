/**
 * S6 L1 "Alertes" (open alerts only) and "Historique des alertes" (B8.5).
 *  - L1: sub-page, large title; B5 learning card on top during learning;
 *    B4 full cards 12 apart (> 70, 40-70, budget / concentration; newest
 *    first; only the newest > 70 highlighted); C1 "Historique des alertes";
 *    empty → C19 shield illustration + history link centred; offline banner;
 *    a card for an alert that arrives live enters (B4 §6), never on first paint.
 *  - History: month groups (15/22 SemiBold headings) of B4 compact rows in
 *    C7 list cards, last 12 months, next page when the end comes into view.
 */
import { useState, type ReactNode } from 'react';
import { ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { Banner, Button, EmptyState, FailedState, ListCard, SkeletonRow, TopBar, Txt } from '../../ui';
import { useT } from '../../i18n';
import { monthName } from '../../lib/spending';
import { zoned } from '../../lib/format';
import { monthGroups, orderOpen, type AlertItem } from '../../lib/alerts';
import type { Freshness } from '../../lib/home';
import { LearningCard } from '../home/HomeScreen';
import { AlertCard, AlertRow } from './AlertPieces';

const M = T.layout.screenMargin;

function Page({ title, onBack, banner, children, onEnd }: { title: string; onBack: () => void; banner?: ReactNode; children: ReactNode; onEnd?: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const onScroll = onEnd ? (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    if (contentOffset.y + layoutMeasurement.height > contentSize.height - 400) onEnd();
  } : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={onBack} />
      <ScrollView onScroll={onScroll} scrollEventThrottle={200} contentContainerStyle={{ paddingHorizontal: M, paddingBottom: insets.bottom + 40 }}>
        <Txt v="titleScreen" accessibilityRole="header" style={{ marginTop: 4 }}>{title}</Txt>
        {banner ? <View style={{ marginTop: 12 }}>{banner}</View> : null}
        {children}
      </ScrollView>
    </View>
  );
}

export type AlertsListProps = {
  items: AlertItem[] | null; loading: boolean; state: Freshness;
  learning: { days: number; ops: number } | null;
  hidden: boolean; tz: string; now: Date; pending: Set<string>;
  onBack: () => void; onOpen: (a: AlertItem) => void; onHistory: () => void; onRetry: () => void;
};

export function AlertsList(p: AlertsListProps) {
  const t = useT();
  const list = orderOpen(p.items ?? []);
  // ids shown at the first paint with data: only cards mounted later animate (B4 §8; `enter` is read at mount)
  const [seen, setSeen] = useState<Set<string> | null>(null);
  if (seen === null && p.items) setSeen(new Set(p.items.map((a) => a.id)));
  const banner = p.state === 'offline' && p.items ? <Banner kind="warning" text={t('state.offline')} /> : undefined;
  const history = (centre: boolean) => (
    <Button variant="text" icon="history" label={t('S6.history')} onPress={p.onHistory} block={false}
      style={{ alignSelf: centre ? 'center' : 'flex-start', marginLeft: centre ? 0 : -12, marginTop: 12 }} />
  );
  let body: ReactNode;
  if (p.loading) {
    body = <View style={{ marginTop: 16, gap: 12 }}><SkeletonRow /><SkeletonRow /><SkeletonRow /></View>;
  } else if (!p.items && p.state !== 'fresh') {
    body = <View style={{ marginTop: 24 }}><FailedState what={t('S6.failed')} onRetry={p.onRetry} /></View>;
  } else if (list.length === 0) {
    body = <View style={{ marginTop: 8 }}><EmptyState illustration="shield" title={t('S6.empty.title')} text={t('S6.empty.text')} />{history(true)}</View>;
  } else {
    body = (
      <View style={{ marginTop: 16 }}>
        {list.map(({ item, highlight }, i) => (
          <View key={item.id} style={{ marginTop: i ? 12 : 0 }}>
            <AlertCard a={item} highlight={highlight} hidden={p.hidden} tz={p.tz} now={p.now} pending={p.pending.has(item.id)}
              enter={!!seen && !seen.has(item.id)} onPress={() => p.onOpen(item)} />
          </View>
        ))}
        {history(false)}
      </View>
    );
  }
  return (
    <Page title={t('S6.title')} onBack={p.onBack} banner={banner}>
      {p.learning ? <View style={{ marginTop: 16, marginBottom: 8 }}><LearningCard days={p.learning.days} ops={p.learning.ops} /></View> : null}
      {body}
    </Page>
  );
}

export type AlertHistoryProps = {
  items: AlertItem[] | null; loading: boolean; state: Freshness; hidden: boolean; tz: string; now: Date; hasMore: boolean;
  onBack: () => void; onOpen: (a: AlertItem) => void; onMore: () => void; onRetry: () => void;
};

export function AlertHistory(p: AlertHistoryProps) {
  const t = useT();
  const nowY = zoned(p.now, p.tz).y;
  const groups = monthGroups(p.items ?? [], p.now, (d) => {
    const z = zoned(d, p.tz);
    const n = monthName({ y: z.y, mo: z.mo }, t.lang, nowY);
    return n.charAt(0).toUpperCase() + n.slice(1);
  });
  const banner = p.state === 'offline' && p.items ? <Banner kind="warning" text={t('state.offline')} /> : undefined;
  let body: ReactNode;
  if (p.loading) body = <View style={{ marginTop: 20, gap: 12 }}><SkeletonRow /><SkeletonRow /><SkeletonRow /></View>;
  else if (!p.items && p.state !== 'fresh') body = <View style={{ marginTop: 24 }}><FailedState what={t('S6.failed')} onRetry={p.onRetry} /></View>;
  else if (groups.length === 0) body = <View style={{ marginTop: 8 }}><EmptyState illustration="shield" title={t('S6.historyEmpty')} text="" /></View>;
  else body = groups.map((g) => (
    <View key={g.key}>
      <Txt spec={{ size: 15, lineHeight: 22, weight: 600 }} accessibilityRole="header" style={{ marginTop: 20, marginBottom: 8 }}>{g.key}</Txt>
      <ListCard inset="none">
        {g.items.map((a) => <AlertRow key={a.id} a={a} hidden={p.hidden} tz={p.tz} onPress={() => p.onOpen(a)} />)}
      </ListCard>
    </View>
  ));
  return (
    <Page title={t('S6.history')} onBack={p.onBack} banner={banner} onEnd={p.hasMore ? p.onMore : undefined}>
      {body}
    </Page>
  );
}
