/**
 * Dev gallery for S6 (B8.5): L1, history, B13, B14, B15 at 360 × 800 with
 * fictitious payees / banks (shapes from dev `list_alerts` / `get_alert`).
 * Query: s=list|history|b13|b14  v=ok|empty|loading|failed|learning|offline|hidden|pending|answered|readonly|legit|fraud|phone|nobank|normal
 *  + why=1 (B15 sheet) method=1 + GalleryFrame overrides.
 */
import { useLocalSearchParams } from 'expo-router';
import type { AlertDetail, AlertItem } from '../../lib/alerts';
import { AlertHistory, AlertsList } from '../../screens/alerts/AlertsScreen';
import { BankNotified, IsItYou } from '../../screens/alerts/AlertDetail';
import { WhySheet } from '../../screens/alerts/WhySheet';

const noop = () => {};
const NOW = new Date(Date.UTC(2026, 11, 1, 9, 30));
const TZ = 'Africa/Dakar';
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

const ACC = { id: 'acc1', kind: 'momo', display_name: 'Kola Money', institution: 'kola_money' };
const BANK: AlertItem = {
  id: 'bank1', kind: 'fraud', band: 'bank', score: 86, status: 'escalated', created_at: ago(18), answered_at: null, decision: null,
  reasons: [{ code: 'R1', params: {}, weight: 72 }, { code: 'UNUSUAL_COMBINATION', params: { f1: 'f10', f2: 'f3' }, weight: 70 }, { code: 'NEW_PAYEE', params: {}, weight: 25 }],
  tx: { id: 't1', amount: { m: 450000, c: 'XOF' }, cp_name: 'Kola Money', booking_ts: ago(20), op_type: 'cash_out', category_id: 'transfers.cash' },
};
const ASK: AlertItem = {
  id: 'ask1', kind: 'anomaly', band: 'ask', score: 58, status: 'awaiting_user', created_at: ago(62), answered_at: null, decision: null,
  reasons: [{ code: 'AMOUNT_VS_PAYEE', params: { x: 6.2 }, weight: 41 }, { code: 'UNUSUAL_HOUR', params: { time: '03:10' }, weight: 22 }, { code: 'NEW_PAYEE', params: {}, weight: 12 }],
  tx: { id: 't2', amount: { m: 180000, c: 'XOF' }, cp_name: 'Awa K.', booking_ts: ago(64), op_type: 'p2p_out', category_id: 'transfers.family' },
};
const BUDGET: AlertItem = {
  id: 'bud1', kind: 'budget', band: 'info', score: null, status: 'open', created_at: ago(60 * 26), answered_at: null, decision: null,
  reasons: [{ code: 'budget80', params: { pct: 84, category: 'groceries', month: '2026-12' } }], tx: null,
};
const CONC: AlertItem = {
  id: 'conc1', kind: 'concentration', band: 'info', score: null, status: 'open', created_at: ago(60 * 50), answered_at: null, decision: null,
  reasons: [{ code: 'concentration_breach', params: { asset: 'Fonds S&P 500', share: 70.5, threshold: 25 } }], tx: null,
};
const OPEN = [CONC, ASK, BUDGET, BANK, { ...BANK, id: 'bank0', created_at: ago(60 * 30), score: 78, tx: { ...BANK.tx!, id: 't0', cp_name: 'Savane Pay', amount: { m: 95000, c: 'XOF' }, op_type: 'merchant', booking_ts: ago(60 * 30) } }];

const HIST: AlertItem[] = [
  { ...ASK, id: 'h1', status: 'confirmed_by_user', created_at: '2026-11-18T10:02:00Z', answered_at: '2026-11-18T10:05:00Z' },
  { ...BANK, id: 'h2', status: 'decided_legit', created_at: '2026-11-12T21:40:00Z', decision: { value: 'legit', at: '2026-11-12T21:52:00Z' } },
  { ...BANK, id: 'h3', status: 'decided_fraud', created_at: '2026-11-03T02:10:00Z', decision: { value: 'fraud', at: '2026-11-03T02:19:00Z' },
    tx: { ...BANK.tx!, cp_name: 'Ibrahima S.', amount: { m: 1250000, c: 'XOF' }, op_type: 'p2p_out' } },
  { ...BUDGET, id: 'h4', status: 'closed', created_at: '2026-10-24T08:00:00Z', reasons: [{ code: 'budget100', params: { pct: 103, category: 'transport' } }] },
  { ...ASK, id: 'h5', status: 'confirmed_by_user', created_at: '2026-10-09T13:00:00Z', reasons: [{ code: 'VELOCITY', params: { n: 5 }, weight: 30 }],
    tx: { ...ASK.tx!, cp_name: 'Boutique Ndiaye', amount: { m: 22500, c: 'XOF' }, op_type: 'merchant' } },
];

function detail(v: string, kind: 'b13' | 'b14'): AlertDetail {
  const base = kind === 'b13' ? ASK : BANK;
  const tx = { ...base.tx!, account: ACC };
  const timeline = [{ status: 'created', at: base.created_at }, { status: 'notified', at: base.created_at },
    ...(kind === 'b14' ? [{ status: 'escalated', at: ago(17) }] : [])];
  const a: AlertDetail = {
    ...base, tx, timeline, bank: { id: 'banque_baobab', name: 'Banque Baobab', phone: v === 'phone' || v === 'fraud' ? '+000 00 00 00' : null },
    answered: null,
    score_breakdown: { learning: false, reasons: base.reasons, bumps: kind === 'b14' ? [{ code: 'new_device', value: 0.1 }, { code: 'no_lock', value: 0.1 }] : [] },
  };
  if (v === 'answered') return { ...a, status: 'confirmed_by_user', answered: { answer: 'me', at: ago(55), device_id: 'other' } };
  if (v === 'readonly') return { ...a, status: 'confirmed_by_user', answered: { answer: 'me', at: ago(55), device_id: 'this' } };
  if (v === 'legit') return { ...a, status: 'decided_legit', timeline: [...timeline, { status: 'decided_legit', at: ago(8) }] };
  if (v === 'fraud') return { ...a, status: 'decided_fraud', timeline: [...timeline, { status: 'decided_fraud', at: ago(8) }] };
  if (v === 'nobank') return { ...a, bank: null };
  if (v === 'normal') return { ...a, score: 22, band: null, status: 'confirmed_by_user', reasons: [], score_breakdown: { reasons: [], bumps: [] } };
  return a;
}

export default function AlertsGallery() {
  const q = useLocalSearchParams<Record<string, string>>();
  const s = q.s ?? 'list';
  const v = q.v ?? 'ok';
  const hidden = v === 'hidden';
  const offline = v === 'offline';
  if (s === 'history') {
    return (
      <AlertHistory items={v === 'empty' ? [] : v === 'loading' || v === 'failed' ? null : HIST} loading={v === 'loading'}
        state={v === 'failed' ? 'error' : offline ? 'offline' : 'fresh'} hidden={hidden} tz={TZ} now={NOW} hasMore={false}
        onBack={noop} onOpen={noop} onMore={noop} onRetry={noop} />
    );
  }
  if (s === 'b13' || s === 'b14') {
    const a = detail(v, s);
    return (
      <>
        {s === 'b13' ? (
          <IsItYou a={a} hidden={hidden} tz={TZ} deviceId="this" pending={v === 'pending'} busy={null} gate={q.gate === 'pin' ? 'pin' : 'system'} offline={offline}
            preselect={q.pre === 'me' || q.pre === 'not_me' ? q.pre : null}
            onBack={noop} onYes={noop} onNo={noop} onWhy={noop} />
        ) : (
          <BankNotified a={a} hidden={hidden} tz={TZ} offline={offline} fetchedAt={NOW.getTime() - 3 * 60_000} onBack={noop} onCall={noop} onWhy={noop} />
        )}
        <WhySheet a={a} open={q.why === '1'} onClose={noop} />
      </>
    );
  }
  const items = v === 'empty' ? [] : v === 'loading' || v === 'failed' ? null : v === 'learning' ? [BUDGET] : OPEN;
  return (
    <AlertsList items={items} loading={v === 'loading'} state={v === 'failed' ? 'error' : offline ? 'offline' : 'fresh'}
      learning={v === 'learning' ? { days: 12, ops: 19 } : null} hidden={hidden} tz={TZ} now={NOW}
      pending={new Set(v === 'pending' ? ['ask1'] : [])} onBack={noop} onOpen={noop} onHistory={noop} onRetry={noop} />
  );
}
