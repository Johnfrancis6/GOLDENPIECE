/**
 * S3 A1 Comptes tab (delegated D10, composed from validated pieces):
 * header (titleScreen + eye + "+"), B1-style hero (label + tags, total,
 * count · freshness line), accounts grouped by kind in C7 list cards of C6
 * rows (C21 monogram, C5 balance), "Toutes les opérations" and "Relier un
 * compte" rows; states C18 skeleton, C19 empty / failed, C8 banners.
 * Pure view: data in props.
 */
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import {
  EmptyState, FailedState, Icon, IconButton, InstitutionBadge, ListCard, ListRow, SkeletonBar, SkeletonRow, Tag, Txt, useLargeFont, type IconName,
} from '../../ui';
import { TAB_BAR_CLEARANCE, type ScrollRef } from '../../ui/TabBar';
import { useT, type StringKey } from '../../i18n';
import type { Home } from '../../lib/api';
import { formatAge, formatAmount, formatAmountShort } from '../../lib/format';
import { accountsTotal, groupAccounts, institutionName, type Account } from '../../lib/accounts';
import type { Freshness } from '../../lib/home';
import { StateBanner } from '../home/HomeScreen';

const M = T.layout.screenMargin;
const B1 = T.block.networthHeader;
const GROUP = T.block.institutionPicker.group;

const GROUP_LABEL: Record<string, StringKey> = { bank: 'acc.group.bank', momo: 'acc.group.momo', card: 'acc.group.card', broker: 'acc.group.broker' };
const KIND_LABEL: Record<string, StringKey> = { bank: 'kind.bank', momo: 'kind.momo', broker: 'kind.broker', card: 'kind.card' };

export type AccountsScreenProps = {
  home: Home | null;
  loading: boolean;
  state: Freshness;
  fetchedAt: number | null;
  now: number;
  demo: boolean;
  hidden: boolean;
  tz: string;
  onEye: () => void;
  onRetry: () => void;
  onOpenAccount: (id: string) => void;
  onLink: () => void;
  onAllOps: () => void;
  /** Pull-to-refresh (simulated provider sync, then the screen data). */
  onPull?: () => void;
  pulling?: boolean;
  scrollRef?: ScrollRef;
};

export function AccountsScreen({ scrollRef, ...p }: AccountsScreenProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const h = p.home;
  return (
    <ScrollView ref={scrollRef} style={{ flex: 1, backgroundColor: c.bg }} showsVerticalScrollIndicator={false}
      refreshControl={p.onPull ? <RefreshControl refreshing={!!p.pulling} onRefresh={p.onPull} tintColor={c.brand.text} colors={[c.brand.text]} progressBackgroundColor={c.surface2} progressViewOffset={insets.top} /> : undefined}
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }}>
      <View style={{ minHeight: T.component.navigation.header.height, flexDirection: 'row', alignItems: 'center', paddingLeft: M, paddingRight: 12, gap: 8 }}>
        <Txt v="titleScreen" accessibilityRole="header" style={{ flex: 1 }}>{t('acc.title')}</Txt>
        <IconButton icon={p.hidden ? 'eye-off' : 'eye'} a11yLabel={p.hidden ? t('eye.show') : t('eye.hide')} onPress={p.onEye} />
        <IconButton icon="plus" a11yLabel={t('acc.add')} onPress={p.onLink} />
      </View>
      <StateBanner state={p.state} fetchedAt={p.fetchedAt} now={p.now} tz={p.tz} lang={t.lang} onRetry={p.onRetry} />
      {p.loading && !h ? <AccountsSkeleton />
        : !h ? <View style={{ paddingTop: 24 }}><FailedState what={t('dest.accounts')} onRetry={p.onRetry} /></View>
        : !h.accounts.length ? (
          <View style={{ paddingTop: 24 }}>
            <EmptyState title={t('acc.empty.title')} text={t('acc.empty.text')} action={{ label: t('acc.add'), icon: 'plus', onPress: p.onLink }} />
          </View>
        )
        : <Body {...p} home={h} />}
    </ScrollView>
  );
}

function Body(p: Omit<AccountsScreenProps, 'scrollRef'> & { home: Home }) {
  const t = useT();
  const large = useLargeFont();
  const h = p.home;
  const total = accountsTotal(h.accounts);
  const groups = groupAccounts(h.accounts);
  const n = h.accounts.length;
  const full = formatAmount(total, h.ref_currency, t.lang);
  const amount = p.hidden ? formatAmount(total, h.ref_currency, t.lang, { hidden: true })
    : full.length > (large ? 11 : 16) ? formatAmountShort(total, h.ref_currency, t.lang) : full;
  const age = p.fetchedAt ? formatAge(new Date(p.fetchedAt), new Date(p.now), p.tz, t.lang).toLowerCase() : null;
  const count = t(n === 1 || (t.lang === 'fr' && n === 0) ? 'acc.count1' : 'acc.count', { n });
  const line = age ? `${count} · ${t('state.updated', { age })}` : count;
  return (
    <>
      {/* hero (B1 structure without glow, as for P1 totals) */}
      <View accessible accessibilityLabel={`${t('acc.total')}, ${p.hidden ? '•••' : full}, ${line}`} style={{ paddingHorizontal: M, paddingTop: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Txt spec={B1.label} tone="secondary">{t('acc.total')}</Txt>
          <Tag label={t('acc.simulation')} />
          {p.demo ? <Tag label={t('card.demo')} tone="brand" /> : null}
        </View>
        <Txt v="amountHero" style={{ marginTop: 4 }} numberOfLines={large ? 2 : 1}>{amount}</Txt>
        <Txt spec={B1.dayLine} tone="secondary" style={{ marginTop: 2 }}>{line}</Txt>
      </View>
      {groups.map((g) => (
        <View key={g.kind} style={{ paddingHorizontal: M, marginTop: GROUP.gapAbove }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: GROUP.gapBelow }}>
            <Txt spec={GROUP.heading} accessibilityRole="header">{t(GROUP_LABEL[g.kind])}</Txt>
            {g.accounts.length > 1 ? (
              <Txt v="caption" tone="secondary" style={{ fontVariant: ['tabular-nums'] }}>
                {formatAmount(g.totalRef, h.ref_currency, t.lang, { row: true, hidden: p.hidden })}
              </Txt>
            ) : null}
          </View>
          <ListCard>
            {g.accounts.map((a) => <AccountRow key={a.id} a={a} refCur={h.ref_currency} hidden={p.hidden} onPress={() => p.onOpenAccount(a.id)} />)}
          </ListCard>
        </View>
      ))}
      <View style={{ paddingHorizontal: M, marginTop: GROUP.gapAbove }}>
        <ListCard>
          <ListRow title={t('acc.allOps')} subtitle={t('acc.allOps.sub')} leading={<RoundIcon icon="receipt-text" />} chevron onPress={p.onAllOps} />
          <ListRow title={t('acc.add')} leading={<RoundIcon icon="plus" brand />} onPress={p.onLink} />
        </ListCard>
      </View>
    </>
  );
}

function AccountRow({ a, refCur, hidden, onPress }: { a: Account; refCur: string; hidden: boolean; onPress: () => void }) {
  const t = useT();
  const inst = institutionName(a.institution);
  const sub = inst && inst !== a.display_name ? inst : t(KIND_LABEL[a.kind] ?? 'kind.bank');
  const bal = formatAmount(a.balance.m, a.balance.c, t.lang, { row: true, hidden });
  const other = a.balance.c !== refCur;
  const approx = other ? `≈ ${formatAmount(a.balance_ref, refCur, t.lang, { row: true, hidden })}` : null;
  return (
    <ListRow title={a.display_name} subtitle={sub} onPress={onPress}
      leading={<InstitutionBadge id={a.institution ?? a.id} name={inst ?? a.display_name} />}
      value={<Txt v="amountRow" tone={a.balance.m < 0 ? 'loss' : 'primary'}>{bal}</Txt>}
      valueSub={approx ? <Txt v="caption" tone="secondary">{approx}</Txt> : undefined}
      a11yLabel={`${a.display_name}, ${sub}, ${hidden ? '•••' : bal}${approx && !hidden ? `, ${approx}` : ''}`} />
  );
}

function RoundIcon({ icon, brand }: { icon: IconName; brand?: boolean }) {
  const { c, scheme } = useTheme();
  const fill = brand ? (scheme === 'dark' ? 'rgba(255,122,47,0.16)' : '#FFE9DC') : c.surface3;
  return (
    <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: fill, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={20} color={brand ? c.brand.text : c.text.secondary} />
    </View>
  );
}

export function AccountsSkeleton() {
  return (
    <View accessibilityLabel="…" style={{ paddingHorizontal: M, paddingTop: 4 }}>
      <SkeletonBar width={120} height={14} />
      <View style={{ marginTop: 10 }}><SkeletonBar width={220} height={T.component.skeleton.bars.heights.hero} /></View>
      <View style={{ marginTop: 10 }}><SkeletonBar width={160} height={12} /></View>
      <View style={{ marginTop: 32 }}><SkeletonBar width={90} height={14} /></View>
      <View style={{ marginTop: 10 }}><SkeletonRow /><SkeletonRow /></View>
      <View style={{ marginTop: 24 }}><SkeletonBar width={110} height={14} /></View>
      <View style={{ marginTop: 10 }}><SkeletonRow /></View>
    </View>
  );
}
