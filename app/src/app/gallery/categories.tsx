/**
 * Dev gallery for A3 / A4 / B22 (B7.2), fixture data only, for the 360 × 800 screenshots.
 * Query: v=tx|tx-alert|tx-credit|tx-missing|picker|apply|list|cat|cat-sub|rule|dialog + GalleryFrame overrides.
 */
import { View } from 'react-native';
import { useGalleryParams } from '../../dev/GalleryFrame';
import { fixtureHome, fixtureTransactions } from '../../dev/fixtures';
import { Dialog } from '../../ui';
import { useT } from '../../i18n';
import { Tree, type Rule, type UserCat } from '../../lib/categories';
import type { TxRow } from '../../lib/sync';
import { TxDetail } from '../../screens/tx/TxDetail';
import { ApplySimilarSheet, CategoryPicker } from '../../screens/tx/CategorySheets';
import { CategoryList, CategoryScreen, RuleSheet, type CatData } from '../../screens/categories/Categories';

const noop = () => {};
const TZ = 'Africa/Dakar';

const USERS: UserCat[] = [
  { id: 'u-boul', parent_id: 'groceries', name: 'Boulangerie', badge: null, hidden: 0 },
  { id: 'u-anim', parent_id: null, name: 'Animaux', badge: 'Loisirs', hidden: 0 },
];
const RULES: Rule[] = [
  { id: 'r1', field: 'remittance', type: 'contains', pattern: 'KOLA SUPERMARCHÉ', category_id: 'groceries.supermarket', source: 'user' },
  { id: 'r2', field: 'remittance', type: 'contains', pattern: 'MARCHÉ SANDAGA', category_id: 'groceries.market', source: 'ai' },
  { id: 'r3', field: 'remittance', type: 'contains', pattern: 'BOULANGERIE JAUNE', category_id: 'u-boul', source: 'user' },
  { id: 'r4', field: 'remittance', type: 'contains', pattern: 'TAXI', category_id: 'transport.taxi', source: 'user' },
];
const STATS = new Map([
  ['groceries', { ops: 12, spentMinor: 41_500 }], ['groceries.supermarket', { ops: 31, spentMinor: 52_300 }],
  ['groceries.market', { ops: 22, spentMinor: 21_200 }], ['u-boul', { ops: 4, spentMinor: 3_000 }],
]);

const TX: TxRow = {
  id: 'g1', account_id: 'acc-bank', booking_ts: '2026-11-28T11:42:00Z', status: 'BOOK', cdt_dbt_ind: 'DBIT', amount_minor: 18_450,
  currency: 'XOF', amount_ref: 18_450, label: 'ACHAT CB 28/11 KOLA SUPERMARCHE', cp_name: 'Kola Supermarché', category_id: 'other',
  category_source: 'keyword', op_type: 'merchant', alert_id: null, row_version: 1, updated_at: '2026-11-28T11:43:00Z',
};

export default function CategoriesGallery() {
  const q = useGalleryParams() as ReturnType<typeof useGalleryParams> & { hidden?: string; queued?: string };
  const t = useT();
  const v = q.v ?? 'tx';
  const hidden = q.hidden === '1';
  const tree = new Tree(t.lang, USERS);
  const data: CatData = { tree, rules: RULES, stats: STATS, currency: 'XOF', loaded: v !== 'list-loading' };
  const home = fixtureHome();
  const bank = home.accounts.find((a) => a.kind === 'bank');

  if (v.startsWith('tx') || v === 'picker' || v === 'apply') {
    const tx: TxRow | null = v === 'tx-missing' ? null
      : v === 'tx-alert' ? { ...TX, cp_name: 'Moussa Diallo', label: 'TRANSFERT P2P', amount_minor: 250_000, booking_ts: '2026-11-30T02:10:00Z', category_id: 'transfers', category_source: 'ai', op_type: 'p2p_out', alert_id: 'al-1', status: 'PDNG' }
      : v === 'tx-credit' ? { ...TX, cdt_dbt_ind: 'CRDT', cp_name: 'Société Baobab SA', label: 'VIREMENT SALAIRE NOVEMBRE', amount_minor: 650_000, category_id: 'income', category_source: 'user_rule', op_type: 'bank_in' }
      : TX;
    const extra = v === 'tx-alert'
      ? { counterparty: { name: 'Moussa Diallo', msisdn_masked: '+221 77 ••• •• 41' }, references: { operator_ref: 'KM2611300210A' }, momo: { op_type: 'p2p_out', balance_after: { m: 61_300, c: 'XOF' } }, charges: { m: 1_250, c: 'XOF' } }
      : { references: { end_to_end_id: 'BBAO-20261128-000184' }, value_date: '2026-11-29' };
    const sample = fixtureTransactions(3, ['acc-bank']).map((r, i) => ({ ...r, cp_name: 'KOLA SUPERMARCHÉ', category_id: i === 2 ? null : 'other' }));
    return (
      <View style={{ flex: 1 }}>
        <TxDetail tx={tx} loaded extra={tx ? extra : null} accountName={bank?.display_name ?? 'Compte courant'} hidden={hidden} tz={TZ}
          queued={q.queued === '1'} onBack={noop} onChangeCategory={noop} onWhy={noop} />
        <CategoryPicker open={v === 'picker'} onClose={noop} tree={tree} selected="other" onPick={noop} />
        <ApplySimilarSheet open={v === 'apply'} onClose={noop} label="KOLA SUPERMARCHÉ" oldName="Autres" newName="Supermarché" count={7}
          sample={sample} tree={tree} tz={TZ} hidden={hidden} makeRule onMakeRule={noop} onApply={noop} onOnly={noop} />
      </View>
    );
  }
  if (v === 'list' || v === 'list-loading') return <CategoryList data={data} onBack={noop} onOpen={noop} onCreate={noop} />;
  const id = v === 'cat-user' ? 'u-anim' : 'groceries';
  return (
    <View style={{ flex: 1 }}>
      <CategoryScreen data={v === 'cat-norule' ? { ...data, rules: [] } : data} id={id} hidden={hidden} onBack={noop}
        onMenu={id === 'u-anim' ? noop : undefined} onSub={noop} onAddSub={noop} onRule={noop} onAddRule={noop} />
      <RuleSheet open={v === 'rule'} rule={RULES[0]} tree={tree} defaultCategory="groceries" onClose={noop} onSave={noop} onDelete={noop} />
      <Dialog open={v === 'dialog'} destructive action={t('B22.delete')} title={t('B22.deleteTitle', { name: 'Boulangerie' })}
        text={t('B22.deleteText', { n: 4, target: 'Courses' })} onClose={noop} onAction={noop} />
    </View>
  );
}
