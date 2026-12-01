/**
 * S3 A2 account detail / all operations (delegated D10, composed):
 * C12 header, summary (C21 monogram 56, institution · kind, C14
 * "simulation", balance amountLarge), B17 search + filters, then the
 * local-cache list in FlashList: sticky day headers (date + day totals),
 * B3 rows grouped in one C7 card per day, 50 rows per page; C18 skeletons
 * until the first sync, C19 empty / no-match states.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LogBox, Platform, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { EmptyState, InstitutionBadge, SkeletonRow, Tag, TopBar, Txt } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import type { SyncEngine, TxRow } from '../../lib/sync';
import { formatAmount } from '../../lib/format';
import { institutionName, type Account } from '../../lib/accounts';
import { PAGE, activeFilterCount, dayItems, dayLabel, type DayHeader, type Item, type TxFilters } from '../../lib/txlist';
import { TxRowView } from './TxRowView';
import { TxFilterBar } from './TxFilters';

// FlashList 2 on react-native-web passes `collapsable` to a DOM node: dev-only React warning, harmless
if (Platform.OS === 'web') LogBox.ignoreLogs(['non-boolean attribute']);

const M = T.layout.screenMargin;
const R = T.component.card.radius;
const KIND_LABEL: Record<string, StringKey> = { bank: 'kind.bank', momo: 'kind.momo', broker: 'kind.broker', card: 'kind.card' };
/** Search typing settles before the local query runs. */
export const SEARCH_DEBOUNCE_MS = 200;

export type AccountDetailProps = {
  /** Filter: one account id, or null for every account ("Toutes les opérations"). */
  accountId: string | null;
  /** Summary data (null while Home is not loaded, or for every account). */
  account: Account | null;
  title: string;
  hidden: boolean;
  tz: string;
  engine: SyncEngine | null;
  /** Bumped by each sync that wrote rows: re-query. */
  txVersion: number;
  txSynced: boolean;
  onBack: () => void;
  onOpenTx?: (id: string) => void;
  /** Filters on arrival (S5 banner "Classer" → uncategorised only). */
  initial?: Omit<TxFilters, 'accountId'>;
};

export function AccountDetail(p: AccountDetailProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const [f, setF] = useState<TxFilters>({ ...p.initial, accountId: p.accountId });
  const [q, setQ] = useState(''); // debounced into f.q
  const [rows, setRows] = useState<TxRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const page = useRef({ next: 0, end: false, loading: false, gen: 0 });

  useEffect(() => {
    const id = setTimeout(() => setF((x) => (x.q === q ? x : { ...x, q })), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [q]);

  // one clock per screen visit: periods and "Aujourd'hui" do not shift under the user's finger
  const [now] = useState(() => new Date());
  /** reset = first page again; keep = same depth (new synced rows arrived). */
  const load = useCallback(async (reset: boolean, keep = false) => {
    const e = p.engine;
    const pg = page.current;
    if (!e || (!reset && (pg.end || pg.loading))) return;
    const gen = reset ? ++pg.gen : pg.gen;
    pg.loading = true;
    try {
      const limit = keep ? Math.max(PAGE, pg.next) : PAGE;
      const r = await e.queryTransactions(f, now, p.tz, reset ? 0 : pg.next, limit);
      if (gen !== pg.gen) return; // filters changed meanwhile
      pg.next = r.next;
      pg.end = r.end;
      setRows((old) => (reset ? r.rows : [...old, ...r.rows]));
      setLoaded(true);
    } finally {
      if (gen === pg.gen) pg.loading = false;
    }
  }, [p.engine, f, now, p.tz]);

  // filters changed → first page; new synced rows → same depth
  useEffect(() => { void load(true); }, [load]);
  const seenVersion = useRef(p.txVersion);
  useEffect(() => {
    if (seenVersion.current === p.txVersion) return;
    seenVersion.current = p.txVersion;
    void load(true, true);
  }, [p.txVersion, load]);

  const { items, headers } = useMemo(() => dayItems(rows, p.tz), [rows, p.tz]);
  const filtered = activeFilterCount(f) > 0 || !!f.q?.trim();

  const renderItem = useCallback(({ item, index }: { item: Item; index: number }) => {
    if (item.type === 'day') return <DayRow h={item} now={now} tz={p.tz} hidden={p.hidden} />;
    const first = items[index - 1]?.type !== 'tx';
    const last = items[index + 1]?.type !== 'tx';
    return (
      <View style={{ marginHorizontal: M, overflow: 'hidden', backgroundColor: c.surface1, borderTopLeftRadius: first ? R : 0, borderTopRightRadius: first ? R : 0,
        borderBottomLeftRadius: last ? R : 0, borderBottomRightRadius: last ? R : 0, marginBottom: last ? 8 : 0 }}>
        {!first ? <View style={{ height: 1, marginLeft: T.component.listRow.separator.insetWithLeading, backgroundColor: c.border.hairline }} /> : null}
        <TxRowView r={item.row} hidden={p.hidden} tz={p.tz} onPress={p.onOpenTx} />
      </View>
    );
  }, [items, now, p.tz, p.hidden, p.onOpenTx, c.border.hairline, c.surface1]);

  const header = (
    <View style={{ paddingBottom: 4 }}>
      {p.account ? <Summary a={p.account} hidden={p.hidden} /> : null}
      <TxFilterBar f={{ ...f, q }} onChange={(n) => { setQ(n.q ?? ''); setF({ ...n, q: f.q }); }} />
    </View>
  );

  const waiting = !loaded || (!rows.length && !p.txSynced);
  const empty = waiting ? (
    <View style={{ marginHorizontal: M, borderRadius: R, backgroundColor: c.surface1, overflow: 'hidden' }}>
      {[0, 1, 2, 3, 4, 5].map((i) => <SkeletonRow key={i} />)}
    </View>
  ) : (
    <View style={{ paddingTop: 16 }}>
      {filtered
        ? <EmptyState title={t('A2.noMatch.title')} text={t('A2.noMatch.text')} />
        : <EmptyState title={t('A2.empty.title')} text={t('A2.empty.text')} />}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={p.onBack} title={p.title} />
      <FlashList
        data={items}
        renderItem={renderItem}
        keyExtractor={(x) => x.key}
        getItemType={(x) => x.type}
        stickyHeaderIndices={headers}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        onEndReached={() => void load(false)}
        onEndReachedThreshold={0.5}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      />
    </View>
  );
}

function Summary({ a, hidden }: { a: Account; hidden: boolean }) {
  const t = useT();
  const inst = institutionName(a.institution);
  const kind = t(KIND_LABEL[a.kind] ?? 'kind.bank');
  const sub = inst && inst !== a.display_name ? `${inst} · ${kind}` : kind;
  const bal = formatAmount(a.balance.m, a.balance.c, t.lang, { hidden });
  return (
    <View accessible accessibilityLabel={`${a.display_name}, ${sub}, ${t('A2.balance')} ${hidden ? '•••' : bal}`}
      style={{ paddingHorizontal: M, paddingTop: 8, paddingBottom: 20, flexDirection: 'row', gap: 16, alignItems: 'center' }}>
      <InstitutionBadge id={a.institution ?? a.id} name={inst ?? a.display_name} size="large" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Txt v="caption" tone="secondary" style={{ flexShrink: 1 }}>{sub}</Txt>
          <Tag label={t('acc.simulation')} />
        </View>
        <Txt v="amountLarge" style={{ marginTop: 2 }} tone={a.balance.m < 0 ? 'loss' : 'primary'}>{bal}</Txt>
      </View>
    </View>
  );
}

function DayRow({ h, now, tz, hidden }: { h: DayHeader; now: Date; tz: string; hidden: boolean }) {
  const { c } = useTheme();
  const t = useT();
  const l = dayLabel(h, now, tz, t.lang);
  const label = l === 'today' ? t('A2.today') : l === 'yesterday' ? t('A2.yesterday') : l;
  // totals without words on screen ("+10 500 F  −23 150 F"), words for TalkBack
  const show = !!h.currency && !hidden;
  const inT = show && h.inMinor ? formatAmount(h.inMinor, h.currency!, t.lang, { row: true, signed: true }) : null;
  const outT = show && h.outMinor ? formatAmount(-h.outMinor, h.currency!, t.lang, { row: true }) : null;
  const a11y = [label, inT && t('A2.dayIn', { amount: inT }), outT && t('A2.dayOut', { amount: outT })].filter(Boolean).join(', ');
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={a11y}
      style={{ minHeight: 36, paddingHorizontal: M, paddingTop: 10, paddingBottom: 6, backgroundColor: c.bg,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
      <Txt spec={{ size: 13, lineHeight: 18, weight: 600 }} tone="secondary" style={{ flexShrink: 0 }}>{label}</Txt>
      {inT || outT ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {inT ? <Txt v="caption" tone="gain" style={{ fontVariant: ['tabular-nums'] }}>{inT}</Txt> : null}
          {outT ? <Txt v="caption" tone="secondary" style={{ fontVariant: ['tabular-nums'] }}>{outT}</Txt> : null}
        </View>
      ) : null}
    </View>
  );
}
