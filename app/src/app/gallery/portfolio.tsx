/**
 * Dev gallery for S4 P1 Portefeuille (B8.1): fictitious portfolio matching the
 * validated B10 / B11 previews, 360 × 800 shots.
 * Query: v=portfolio|loading|failed|empty|nodebt|hidden|selected + offline=1 + trade=pending|rejected (B8.2)|pendingHoldings (B8.3: one property, one debt queued) + GalleryFrame overrides.
 */
import { useState } from 'react';
import { useGalleryParams } from '../../dev/GalleryFrame';
import { PlacementsScreen, type PSection } from '../../screens/placements/PlacementsScreen';
import type { Portfolio } from '../../lib/portfolio';
import fixture from '../../dev/portfolio.fixture.json';

const noop = () => {};
const NOW = Date.UTC(2026, 10, 30, 19, 45);

function variant(v: string): Portfolio | null {
  const base = fixture as unknown as Portfolio;
  if (v === 'loading' || v === 'failed') return null;
  if (v === 'empty') {
    return { ...base, positions: [], real_estate: [], debts: [], change_month: null,
      allocation: { class: [], currency: [], country: [] }, totals: { positions_ref: 0, real_estate_ref: 0, debts_ref: 0, investments_ref: 0 } };
  }
  if (v === 'nodebt') {
    return { ...base, debts: [], change_month: { abs: -46426, pct: -1.75, from: '2026-10-31', to: '2026-11-30' }, totals: { ...base.totals, debts_ref: 0 } };
  }
  return base;
}

export default function PortfolioGallery() {
  const q = useGalleryParams() as ReturnType<typeof useGalleryParams> & { offline?: string; trade?: string };
  const v = q.v ?? 'portfolio';
  const [section, setSection] = useState<PSection>('portfolio');
  return (
    <PlacementsScreen section={section} onSection={setSection} markets={null} marketsLoading={false}
      portfolio={variant(v)} portfolioLoading={v === 'loading'}
      state={q.offline === '1' ? 'offline' : 'fresh'} fetchedAt={NOW - 2 * 60_000} tz="Africa/Abidjan"
      now={NOW} hidden={v === 'hidden'}
      onEye={noop} onRetry={noop} onAdd={noop} onQuote={noop}
      pendingTrades={q.trade === 'pending' ? new Set(['SPY', ...(variant(v)?.positions.map((x) => x.instrument_id).slice(0, 1) ?? [])])
        : q.trade === 'pendingHoldings' ? new Set(['00000000-0000-4000-b810-0000000000e1', '00000000-0000-4000-b810-0000000000d2']) : undefined}
      onRejectedTrade={q.trade === 'rejected' ? noop : undefined} />
  );
}
