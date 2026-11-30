/**
 * S3 A3 operation detail (delegated D10, composed from validated pieces):
 * C12 header, hero (C21 category badge 56, payee, signed amountHero, date ·
 * time, C14 tags), alert link row (→ B15 "Pourquoi ?"), category card (C6 row,
 * "Modifier" → A4), then a B20-style key-value card with the plain-named ISO
 * fields (local row first, `get_transaction` extras when online).
 */
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { CategoryBadge, EmptyState, Icon, ListCard, ListRow, Tag, TopBar, Txt, initials, institutionColour, useLargeFont } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import type { TxRow } from '../../lib/sync';
import { formatAmount, formatDate, formatTime } from '../../lib/format';
import { badgeKey, categoryName } from '../../lib/home';
import { KV } from '../accounts/LinkPieces';

const M = T.layout.screenMargin;
const BADGE_TEXT = T.component.badge.institution.text;

/** `api.get_transaction` (API.md §2.3); every field optional: the screen shows what it gets. */
export type TxExtra = {
  counterparty?: { name?: string | null; iban_masked?: string | null; msisdn_masked?: string | null; bic?: string | null } | null;
  references?: { end_to_end_id?: string | null; tx_id?: string | null; operator_ref?: string | null } | null;
  value_date?: string | null;
  charges?: { m: number | string; c: string } | null;
  momo?: { op_type?: string | null; agent_id?: string | null; balance_after?: { m: number | string; c: string } | null } | null;
};

export type TxDetailProps = {
  tx: TxRow | null;
  /** null while the local row is read. */
  loaded: boolean;
  extra: TxExtra | null;
  accountName: string | null;
  hidden: boolean;
  tz: string;
  /** A category change of this row waits in the outbox (B22 §6 "en attente"). */
  queued: boolean;
  onBack: () => void;
  onChangeCategory: () => void;
  onWhy: () => void;
};

export function TxDetail(p: TxDetailProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const r = p.tx;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={p.onBack} title={t('A3.title')} />
      {!r ? (
        p.loaded ? <View style={{ paddingTop: 32 }}><EmptyState title={t('A3.missing.title')} text={t('A3.missing.text')} /></View> : null
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: M, paddingBottom: insets.bottom + 40 }}>
          <Hero r={r} hidden={p.hidden} tz={p.tz} />
          {r.alert_id ? (
            <ListCard style={{ marginTop: 20 }}>
              <ListRow title={t('A3.why')} titleColor={c.brand.text} titleWeight={600} onPress={p.onWhy}
                subtitle={t('A3.alert')} a11yLabel={`${t('A3.alert')}, ${t('A3.why')}`}
                leading={<View style={{ width: 40, alignItems: 'center' }}><Icon name="shield-alert" size={24} color={c.loss} /></View>} />
            </ListCard>
          ) : null}
          <CategoryCard r={r} queued={p.queued} onPress={p.onChangeCategory} />
          <Details r={r} extra={p.extra} accountName={p.accountName} hidden={p.hidden} tz={p.tz} />
        </ScrollView>
      )}
    </View>
  );
}

function Hero({ r, hidden, tz }: { r: TxRow; hidden: boolean; tz: string }) {
  const t = useT();
  const name = r.cp_name || r.label || t('category.uncategorised');
  const credit = r.cdt_dbt_ind === 'CRDT';
  const amt = formatAmount(credit ? r.amount_minor : -r.amount_minor, r.currency, t.lang, { signed: credit, hidden });
  const at = new Date(r.booking_ts);
  const when = `${formatDate(at, tz, t.lang, true)} · ${formatTime(at, tz)}`;
  const pending = r.status === 'PDNG';
  return (
    <View accessible accessibilityLabel={`${name}, ${amt}, ${when}${pending ? `, ${t('A2.pending')}` : ''}${r.alert_id ? `, ${t('A2.flagged')}` : ''}`}
      style={{ alignItems: 'center', paddingTop: 12, gap: 8 }}>
      {r.category_id ? <CategoryBadge category={badgeKey(r.category_id)} size="large" /> : (
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: institutionColour(name), alignItems: 'center', justifyContent: 'center' }}>
          <Txt fixed spec={{ size: 18, lineHeight: 24, weight: 600 }} color={BADGE_TEXT}>{initials(name)}</Txt>
        </View>
      )}
      <Txt v="titleSection" align="center" style={{ marginTop: 4 }}>{name}</Txt>
      <Txt v="amountHero" align="center" tone={credit ? 'gain' : 'primary'} style={{ opacity: pending ? 0.7 : 1 }}>{amt}</Txt>
      <Txt v="caption" tone="secondary" align="center">{when}</Txt>
      {pending || r.alert_id ? (
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {pending ? <Tag label={t('A2.pending')} icon="clock" /> : null}
          {r.alert_id ? <Tag label={t('A2.flagged')} tone="loss" icon="shield-alert" /> : null}
        </View>
      ) : null}
    </View>
  );
}

function CategoryCard({ r, queued, onPress }: { r: TxRow; queued: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const t = useT();
  // 200 % font: the badge gives its width to the words (D12, no word cut); the hero above already shows it
  const large = useLargeFont();
  const name = (r.category_id ? categoryName(r.category_id, t.lang) : null) ?? t('category.uncategorised');
  const src = (`A3.source.${r.category_id ? r.category_source ?? 'none' : 'none'}`) as StringKey;
  const srcText = t(src) === src ? t('A3.source.keyword') : t(src);
  return (
    <View style={{ marginTop: 24 }}>
      <Txt v="caption" tone="secondary" weight={600} style={{ marginBottom: 8, marginLeft: 4 }}>{t('A3.category')}</Txt>
      <ListCard>
        <ListRow title={name} subtitle={srcText} onPress={onPress} a11yLabel={`${t('A3.category')} ${name}, ${srcText}${queued ? `, ${t('A3.queued')}` : ''}, ${t('A3.change')}`}
          leading={large ? undefined : <CategoryBadge category={badgeKey(r.category_id)} />}
          value={<Txt v="body" weight={600} color={c.brand.text}>{t('A3.change')}</Txt>}
          valueSub={queued ? <Tag label={t('A3.queued')} icon="clock" /> : undefined} />
      </ListCard>
    </View>
  );
}

const OP_KEYS = new Set(['cash_in', 'cash_out', 'p2p_in', 'p2p_out', 'merchant', 'bill', 'airtime', 'bank_in', 'bank_out', 'fee', 'reversal']);

function Details({ r, extra, accountName, hidden, tz }: { r: TxRow; extra: TxExtra | null; accountName: string | null; hidden: boolean; tz: string }) {
  const t = useT();
  const credit = r.cdt_dbt_ind === 'CRDT';
  const op = extra?.momo?.op_type ?? r.op_type;
  const cp = extra?.counterparty;
  const number = cp?.msisdn_masked || cp?.iban_masked || null;
  const ref = extra?.references?.operator_ref || extra?.references?.end_to_end_id || extra?.references?.tx_id || null;
  const money = (x: { m: number | string; c: string }) => formatAmount(Number(x.m), x.c, t.lang, { hidden });
  const rows: [string, string][] = [];
  if (accountName) rows.push([t('A3.account'), accountName]);
  rows.push([t('A3.status'), t(`A3.status.${r.status}` as StringKey) ?? r.status]);
  if (op && OP_KEYS.has(op)) rows.push([t('A3.type'), t(`op.${op}` as StringKey)]);
  if (r.cp_name) rows.push([credit ? t('A3.from') : t('A3.to'), cp?.name || r.cp_name]);
  if (number) rows.push([t('A3.number'), number]);
  if (r.label && r.label !== r.cp_name) rows.push([t('A3.label'), r.label]);
  if (extra?.value_date) rows.push([t('A3.valueDate'), formatDate(new Date(`${extra.value_date}T12:00:00Z`), tz, t.lang, true)]);
  if (extra?.charges && Number(extra.charges.m) > 0) rows.push([t('A3.charges'), money(extra.charges)]);
  if (extra?.momo?.balance_after) rows.push([t('A3.balanceAfter'), money(extra.momo.balance_after)]);
  if (ref) rows.push([t('A3.reference'), ref]);
  return (
    <ListCard inset="none" style={{ marginTop: 24 }}>
      {rows.map(([k, v]) => (
        <View key={k} accessible accessibilityLabel={`${k}, ${v}`}><KV k={k}><Txt v="body" selectable>{v}</Txt></KV></View>
      ))}
    </ListCard>
  );
}
