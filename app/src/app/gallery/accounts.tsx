/**
 * Dev gallery for S3 Accounts (B7.1): every state with fixture data, for the
 * 360 × 800 screenshots and the 1,000-row scroll test (DEVICE_TEST #6).
 * Query: v=list|loading|empty|failed|detail|all|perf|nomatch|picker|consent|linking|done|failed-link
 *        + the GalleryFrame overrides (scheme, lang, scale, reduced).
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import * as SQLite from 'expo-sqlite';
import { useT } from '../../i18n';
import { StepScreen } from '../../ui';
import { useGalleryParams } from '../../dev/GalleryFrame';
import { fixtureHome, fixtureTransactions } from '../../dev/fixtures';
import { migrate } from '../../lib/db/schema';
import type { Db } from '../../lib/db/types';
import { SyncEngine } from '../../lib/sync';
import { AccountsScreen } from '../../screens/accounts/AccountsScreen';
import { AccountDetail } from '../../screens/accounts/AccountDetail';
import { ConsentCard, DoneCard } from '../../screens/accounts/LinkPieces';
import LinkPicker from '../account/link';

const NOW = Date.UTC(2026, 10, 30, 17, 5);
const noop = () => {};

/** In-memory SQLite with N fixture rows, through the real SyncEngine query. */
function useFixtureEngine(n: number) {
  const [e, setE] = useState<SyncEngine | null>(null);
  useEffect(() => {
    if (!n) return;
    let live = true;
    (async () => {
      const db = (await SQLite.openDatabaseAsync(':memory:')) as unknown as Db;
      await migrate(db);
      const home = fixtureHome();
      const rows = fixtureTransactions(n, home.accounts.map((a) => a.id));
      await db.withTransactionAsync(async () => {
        for (const r of rows) {
          await db.runAsync(
            `insert into transactions (id, account_id, booking_ts, status, cdt_dbt_ind, amount_minor, currency, amount_ref, label, cp_name,
              category_id, category_source, op_type, alert_id, row_version, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            r.id, r.account_id, r.booking_ts, r.status, r.cdt_dbt_ind, r.amount_minor, r.currency, r.amount_ref, r.label, r.cp_name,
            r.category_id, r.category_source, r.op_type, r.alert_id, r.row_version, r.updated_at);
        }
      });
      if (live) setE(new SyncEngine(db, async () => ({}) as never));
    })();
    return () => { live = false; };
  }, [n]);
  return e;
}

export default function AccountsGallery() {
  const q = useGalleryParams() as ReturnType<typeof useGalleryParams> & { hidden?: string };
  const t = useT();
  const v = q.v ?? 'list';
  const home = fixtureHome();
  const hidden = q.hidden === '1';
  const detail = ['detail', 'all', 'perf', 'nomatch'].includes(v);
  const engine = useFixtureEngine(detail ? (v === 'perf' ? 1000 : 120) : 0);

  if (detail) {
    const acc = v === 'detail' || v === 'nomatch' ? home.accounts.find((a) => a.kind === 'bank') ?? null : null;
    if (!engine) return <View style={{ flex: 1 }} />;
    return <AccountDetail accountId={v === 'perf' || v === 'all' ? null : acc?.id ?? null} account={acc}
      title={acc?.display_name ?? t('acc.allOps')} hidden={hidden} tz="Africa/Dakar" engine={engine} txVersion={0} txSynced onBack={noop} />;
  }
  if (v === 'picker') return <LinkPicker />;
  const consent = { institution: 'kola_money', institution_name: 'Kola Money', scopes: ['balances', 'transactions'], history_days: 365, simulated: true };
  if (v === 'consent' || v === 'linking') {
    return <StepScreen icon="link" title={v === 'consent' ? t('O15b.title', { name: 'Kola Money' }) : t('O15c.linking', { name: 'Kola Money' })}
      text={v === 'consent' ? t('O15b.text') : t('O15c.linkingText')} slot={<ConsentCard c={consent} />}
      primaryLabel={t('O15b.primary')} onPrimary={noop} primaryLoading={v === 'linking'}
      secondary={v === 'consent' ? { label: t('O15b.decline'), onPress: noop } : undefined} onBack={v === 'consent' ? noop : undefined} />;
  }
  if (v === 'done') {
    return <StepScreen icon="circle-check-big" title={t('O15c.done.title')} text={t('O15c.done.text', { n: 412 })}
      slot={<DoneCard accounts={[{ id: 'k', kind: 'momo', display_name: 'Kola Money', institution: 'kola_money', currency: 'XOF', balance: null }]} />}
      primaryLabel={t('O15c.done.primary')} onPrimary={noop} />;
  }
  if (v === 'failed-link') {
    return <StepScreen icon="wifi-off" tone="warning" title={t('O15c.fail.title')} text={t('O15c.fail.offline')}
      primaryLabel={t('failed.retry')} onPrimary={noop} secondary={{ label: t('O15c.done.primary'), onPress: noop }} onBack={noop} />;
  }
  const empty = { ...home, accounts: [], counts: { accounts: 0, positions: 0 } };
  return (
    <AccountsScreen home={v === 'loading' || v === 'failed' ? null : v === 'empty' ? empty : home} loading={v === 'loading'}
      state="fresh" fetchedAt={NOW - 4 * 60_000} now={NOW} demo hidden={hidden} tz="Africa/Dakar"
      onEye={noop} onRetry={noop} onOpenAccount={noop} onLink={noop} onAllOps={noop} />
  );
}
