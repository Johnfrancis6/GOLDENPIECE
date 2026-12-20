/**
 * Dev gallery for S4 P6 asset detail (B8.2): real `get_asset` payloads of SPY
 * from dev (3M / 1A / 5A, demo position), 360 × 800 shots.
 * Query: v=asset|loading|failed|nopos|monthly|hidden, range=3M|1Y|5Y, mode=line|candles, scrub=<i>, table=1, offline=1.
 */
import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { AssetDetail, type ChartMode } from '../../screens/placements/AssetDetail';
import type { Asset, Range } from '../../lib/asset';
import fixture from '../../dev/asset.fixture.json';

const noop = () => {};
const NOW = Date.UTC(2026, 10, 30, 19, 50);
const F = fixture as unknown as Record<Range, Asset>;

function variant(v: string, r: Range): Asset | null {
  const a = F[r];
  if (v === 'loading' || v === 'failed') return null;
  if (v === 'nopos') return { ...a, my_position: null };
  if (v === 'monthly') {
    return {
      ...F['5Y'], range: r, instrument: { id: 'COCOA', name: 'Cacao', class: 'commodity', currency: 'USD', unit: 't', proxy_of: null, group: 'agri' },
      candles: F['5Y'].candles.map(([d, , , , c]) => [d, c * 11, c * 11, c * 11, c * 11]),
      stats: { ...a.stats, freshness: 'monthly', last: 8016.58, change_1d: null, as_of: '2026-11-01', vol_ann: null, beta: null },
      my_position: null, attribution_text_key: 'attr.fred', history_attribution_text_key: 'attr.fred',
    } as Asset;
  }
  return a;
}

export default function AssetGallery() {
  const q = useLocalSearchParams<{ v?: string; range?: string; mode?: string; scrub?: string; table?: string; offline?: string }>();
  const v = q.v ?? 'asset';
  const [range, setRange] = useState<Range>((q.range as Range) ?? '1Y');
  return (
    <AssetDetail id="SPY" asset={variant(v, range)} loading={v === 'loading'} range={range} onRange={setRange}
      mode={(q.mode as ChartMode) ?? 'line'} state={q.offline === '1' ? 'offline' : 'fresh'} fetchedAt={NOW - 3 * 60_000}
      tz="Africa/Abidjan" now={NOW} hidden={v === 'hidden'} onBack={noop} onRetry={noop} onTrade={noop}
      initialScrub={q.scrub ? Number(q.scrub) : undefined} initialTable={q.table === '1'} />
  );
}
