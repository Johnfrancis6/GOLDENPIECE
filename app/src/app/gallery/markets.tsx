/**
 * Dev gallery for S4 P7 Marchés (B7.6): a captured dev `get_markets` payload (public market data), 360 × 800 shots.
 * Query: v=markets|loading|failed|stale|soon + offline=1 + GalleryFrame overrides.
 */
import { useState } from 'react';
import { useGalleryParams } from '../../dev/GalleryFrame';
import { PlacementsScreen, type PSection } from '../../screens/placements/PlacementsScreen';
import type { Markets } from '../../lib/markets';
import fixture from '../../dev/markets.fixture.json';

const noop = () => {};
const NOW = Date.UTC(2026, 10, 30, 19, 20);

export default function MarketsGallery() {
  const q = useGalleryParams() as ReturnType<typeof useGalleryParams> & { offline?: string };
  const v = q.v ?? 'markets';
  const [section, setSection] = useState<PSection>(v === 'soon' ? 'risk' : 'markets');
  const markets = v === 'loading' || v === 'failed' ? null : (fixture as unknown as Markets);
  return (
    <PlacementsScreen section={section} onSection={setSection} markets={markets} marketsLoading={v === 'loading'}
      state={q.offline === '1' ? 'offline' : 'fresh'} fetchedAt={NOW - 2 * 60_000} tz="Africa/Dakar"
      now={v === 'stale' ? NOW + 9 * 86_400_000 : NOW} hidden={false}
      onEye={noop} onRetry={noop} onAdd={noop} onQuote={noop} />
  );
}
