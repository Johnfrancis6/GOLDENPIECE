import {
  DONUT, arcs, classKey, debtRows, heldPositions, hitSlice, isEmpty, netValue, pricesAsOf, qtyText, rateText, reStale, resetSlots,
  shareText, slices, subPart, type Portfolio, type Position,
} from '../src/lib/portfolio';
import fixture from '../src/dev/portfolio.fixture.json';

const pf = fixture as unknown as Portfolio;
const NOW = Date.UTC(2026, 10, 30, 19, 45);
const pos = (o: Partial<Position>): Position => ({ ...pf.positions[0], ...o });

describe('P1 portfolio', () => {
  beforeEach(() => resetSlots());

  test('net value = investments − debts (validated example 44 295 000)', () => {
    expect(netValue(pf)).toBe(44_295_000);
  });

  test('positions by value, fully sold lines hidden, empty detection', () => {
    expect(heldPositions(pf).map((x) => x.instrument_id)).toEqual(['SPY', 'SNTS', 'XAU', 'BTC']);
    const sold = { ...pf, positions: [...pf.positions, pos({ instrument_id: 'OLD', qty: 0, value_ref: 0 })] };
    expect(heldPositions(sold)).toHaveLength(4);
    expect(isEmpty(pf)).toBe(false);
    expect(isEmpty({ ...pf, positions: [], real_estate: [], debts: [] })).toBe(true);
    expect(debtRows(pf).map((d) => d.name)).toEqual(['Prêt immobilier', 'Crédit auto']);
  });

  test('freshness: newest delayed price', () => {
    expect(pricesAsOf(pf)).toBe('2026-11-30T19:39:48+00:00');
    expect(pricesAsOf({ ...pf, positions: [] })).toBe('2026-11-30');
  });

  test('class slices: fixed F1 slots, merged etf + index proxy', () => {
    const s = slices(pf, 'class');
    expect(s.map((x) => [x.key, x.slot])).toEqual([['realEstate', 3], ['funds', 1], ['stocks', 0], ['commoditiesCash', 5], ['crypto', 4]]);
    const merged = slices({ ...pf, allocation: { ...pf.allocation, class: [{ key: 'etf', value_ref: 60, share: 0.6 }, { key: 'index_proxy', value_ref: 40, share: 0.4 }] } }, 'class');
    expect(merged).toEqual([{ key: 'funds', value_ref: 100, share: 1, slot: 1 }]);
    expect(classKey('equity')).toBe('stocks');
    expect(classKey('fx')).toBe('commoditiesCash');
  });

  test('country slots kept for the session; > 7 keys → 6 + Autres', () => {
    expect(slices(pf, 'country').map((x) => x.slot)).toEqual([0, 1, 2, 3]);
    const re = { ...pf, allocation: { ...pf.allocation, country: [...pf.allocation.country].reverse() } };
    expect(slices(re, 'country').find((x) => x.key === 'CI')?.slot).toBe(0);
    const many = Array.from({ length: 9 }, (_, i) => ({ key: `C${i}`, value_ref: 100 - i, share: (100 - i) / 864 }));
    const s = slices({ ...pf, allocation: { ...pf.allocation, country: many } }, 'country');
    expect(s).toHaveLength(7);
    expect(s[6].slot).toBe('other');
    expect(s[6].keys?.map((k) => k.key)).toEqual(['C6', 'C7', 'C8']);
  });

  test('donut arcs: 2 dp gaps, thin slice ≥ 1.5°, single key = full ring, hit test', () => {
    expect(arcs([1])).toEqual([{ start: 0, end: 360 }]);
    const a = arcs([0.864, 0.071, 0.031, 0.023, 0.005]);
    const gap = (DONUT.gap / (2 * Math.PI * (DONUT.outer - DONUT.stroke / 2))) * 360;
    expect(a[1].start - a[0].end).toBeCloseTo(gap, 6);
    expect(a[4].end - a[4].start).toBeGreaterThanOrEqual(1.5 - 1e-9);
    expect(a[4].end + gap / 2).toBeCloseTo(360, 6);
    // 3 o'clock on the ring = 90° → inside the first (large) slice; centre and outside → nothing
    expect(hitSlice(100 + 84, 100, a)).toBe(0);
    expect(hitSlice(100, 100, a)).toBeNull();
    expect(hitSlice(100, -10, a)).toBeNull();
  });

  test('B10 subtitles and units', () => {
    expect(qtyText(pos({ class: 'equity', qty: 120 }), 'fr')).toBe('120 titres');
    expect(qtyText(pos({ class: 'etf', qty: 14 }), 'en')).toBe('14 units');
    expect(qtyText(pos({ class: 'crypto', instrument_id: 'BTC', qty: 0.012 }), 'fr')).toBe('0,012 BTC');
    expect(qtyText(pos({ class: 'commodity', instrument_id: 'XAU', qty: 0.5 }), 'fr')).toBe('0,5 oz');
    expect(qtyText(pos({ class: 'equity', qty: 1250 }), 'fr')).toBe('1 250 titres');
    expect(subPart(pos({ proxy_of: 'S&P 500', instrument_id: 'SPY', price_as_of: '2026-11-30T19:00:00Z' }), NOW, 'Africa/Abidjan', 'fr')).toEqual({ kind: 'proxy', ticker: 'SPY' });
    expect(subPart(pos({ freshness: 'monthly' }), NOW, 'Africa/Abidjan', 'fr')).toEqual({ kind: 'monthly' });
    expect(subPart(pos({ price_as_of: '2026-11-10T12:00:00Z' }), NOW, 'Africa/Abidjan', 'fr')).toEqual({ kind: 'stale', date: '10 nov. 2026' });
    expect(subPart(pos({ price_as_of: '2026-11-30T12:00:00Z', proxy_of: null }), NOW, 'Africa/Abidjan', 'fr')).toBeNull();
  });

  test('real estate "À réévaluer" after 6 months; rates and shares', () => {
    const r = pf.real_estate[0];
    expect(reStale({ ...r, stale: false, valued_on: '2026-09-14' }, NOW)).toBe(false);
    expect(reStale({ ...r, stale: false, valued_on: '2026-05-29' }, NOW)).toBe(true);
    expect(rateText(650, 'fr')).toBe('6,5 %');
    expect(rateText(900, 'en')).toBe('9%');
    expect(rateText(725, 'fr')).toBe('7,25 %');
    expect(shareText(0.8644, 'fr')).toBe('86,4 %');
    expect(shareText(0.0105, 'en')).toBe('1.1%');
  });
});
