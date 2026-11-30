/**
 * Dev gallery for S5 Aperçu + Flux (B7.3), fixture data only, for the 360 × 800 screenshots.
 * Query: v=overview|flows|budgets|loading|empty|closed|over|noincome|first + hidden=1, offline=1, expanded=1 + GalleryFrame overrides.
 */
import { useState } from 'react';
import { useGalleryParams } from '../../dev/GalleryFrame';
import { useT } from '../../i18n';
import { Tree } from '../../lib/categories';
import { buildSpending, type Agg, type Ym } from '../../lib/spending';
import { SpendingScreen } from '../../screens/spending/SpendingScreen';
import type { Section } from '../../screens/spending/Pieces';

const noop = () => {};
const NOW = Date.UTC(2026, 10, 22, 14, 5);
const a = (category_id: string | null, dir: 'CRDT' | 'DBIT', amt: number, n = 1): Agg => ({ category_id, dir, amt, n });

/** A Dakar month close to the S5 preview: 650 000 F in, 558 000 F out, 12 to sort. */
const NOV: Agg[] = [
  a('income.salary', 'CRDT', 520_000), a('income.business', 'CRDT', 130_000, 3),
  a('housing.rent', 'DBIT', 200_000), a('groceries.market', 'DBIT', 60_000, 14), a('groceries.supermarket', 'DBIT', 58_000, 6),
  a('transport.taxi', 'DBIT', 40_000, 18), a('transport.fuel', 'DBIT', 22_000, 2), a('bills.electricity', 'DBIT', 30_000),
  a('bills.water', 'DBIT', 18_000), a('health.pharmacy', 'DBIT', 35_000, 3), a('restaurant.eating_out', 'DBIT', 28_000, 4),
  a('leisure.subscriptions', 'DBIT', 22_000, 2), a('education.supplies', 'DBIT', 15_000), a('transfers.family', 'DBIT', 15_000),
  a(null, 'DBIT', 15_000, 12), a('savings.tontine', 'DBIT', 50_000), a('transfers.internal', 'DBIT', 80_000),
];
const OCT: Agg[] = [
  a('income.salary', 'CRDT', 520_000), a('housing.rent', 'DBIT', 200_000), a('groceries.market', 'DBIT', 103_000, 20),
  a('transport.taxi', 'DBIT', 70_000, 20), a('bills.electricity', 'DBIT', 50_000), a('health.pharmacy', 'DBIT', 20_000),
  a('restaurant.eating_out', 'DBIT', 35_000), a('leisure.outings', 'DBIT', 30_000), a('education.supplies', 'DBIT', 15_000),
  a('transfers.family', 'DBIT', 25_000), a(null, 'DBIT', 86_000, 9),
];

export default function SpendingGallery() {
  const q = useGalleryParams() as ReturnType<typeof useGalleryParams> & { hidden?: string; offline?: string };
  const t = useT();
  const v = q.v ?? 'overview';
  const tree = new Tree(t.lang);
  const [section, setSection] = useState<Section>(v === 'flows' || v === 'over' || v === 'noincome' ? 'flows' : v === 'budgets' ? 'budgets' : 'overview');
  const nov: Ym = { y: 2026, mo: 11 };
  const oct: Ym = { y: 2026, mo: 10 };
  const month = v === 'closed' ? oct : nov;
  const cur = v === 'over' ? [a('income.salary', 'CRDT', 510_000), ...NOV.filter((x) => x.dir === 'DBIT')]
    : v === 'noincome' ? NOV.filter((x) => x.dir === 'DBIT')
    : v === 'closed' ? OCT
    : NOV;
  const prev = v === 'first' ? [] : v === 'closed' ? [a('housing.rent', 'DBIT', 200_000), a('groceries.market', 'DBIT', 98_000)] : OCT;
  const spending = v === 'loading' ? null
    : v === 'empty' ? buildSpending(nov, false, [], OCT, OCT, tree)
    : buildSpending(month, v === 'closed', cur, prev, prev, tree);
  return (
    <SpendingScreen spending={spending} loading={v === 'loading'} months={[nov, oct, { y: 2026, mo: 9 }, { y: 2026, mo: 8 }]} month={month} onMonth={noop}
      section={section} onSection={setSection} tree={tree} rulesCount={4} currency="XOF" hidden={q.hidden === '1'} tz="Africa/Dakar" now={NOW}
      state={q.offline === '1' ? 'offline' : 'fresh'} fetchedAt={NOW - 3 * 60_000}
      onEye={noop} onRetry={noop} onSort={noop} onRules={noop} onCreateBudget={noop} onAddIncome={noop} />
  );
}
