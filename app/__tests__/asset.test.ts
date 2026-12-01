import {
  candleGeom, candlesFor, canShowCandles, monotonePath, positionView, rangeChange, scrubDate, timeLabel, timeTicks, toWeekly,
  valueTicks, weekOf, yScale, type Asset, type Candle,
} from '../src/lib/asset';
import {
  cleanDecimal, firstError, parseDecimal, priceCurrency, toMinor, tradeArgs, tradeTotal, validateTrade, type TradeInput,
} from '../src/lib/trade';
import fixture from '../src/dev/asset.fixture.json';

const A = fixture as unknown as Record<'3M' | '1Y' | '5Y', Asset>;

describe('P6 asset detail', () => {
  test('candles per range: 3M daily ≤ 63, 1A weekly ≈ 52, 5A monthly 60 (G6 §1)', () => {
    expect(candlesFor(A['3M'], 'candles').length).toBeLessThanOrEqual(63);
    const w = candlesFor(A['1Y'], 'candles');
    expect(w.length).toBeGreaterThanOrEqual(50);
    expect(w.length).toBeLessThanOrEqual(54);
    expect(candlesFor(A['1Y'], 'line').length).toBe(A['1Y'].candles.length);
    expect(candlesFor(A['5Y'], 'candles').length).toBe(60);
  });

  test('weekly grouping: Monday key, first open, last close, max high, min low', () => {
    expect(weekOf('2026-11-27')).toBe('2026-11-23');
    expect(weekOf('2026-11-23')).toBe('2026-11-23');
    const d: Candle[] = [['2026-11-23', 10, 12, 9, 11], ['2026-11-24', 11, 15, 10, 14], ['2026-11-30', 14, 14, 13, 13]];
    expect(toWeekly(d)).toEqual([['2026-11-23', 10, 15, 9, 14], ['2026-11-30', 14, 14, 13, 13]]);
  });

  test('monotone line never overshoots between two equal points', () => {
    const p = monotonePath([[0, 10], [10, 0], [20, 0], [30, 10]]);
    expect(p.startsWith('M0.0,10.0C')).toBe(true);
    // control points of the flat middle segment stay at y = 0
    const seg = p.split('C')[2];
    expect(seg).toBe('13.3,0.0 16.7,0.0 20.0,0.0');
  });

  test('candle geometry: body 60 % of the slot, min 2 dp, doji 1 dp, colour by close ≥ open', () => {
    const c: Candle[] = [['a', 10, 12, 9, 11], ['b', 11, 11, 11, 11], ['c', 11, 12, 8, 9]];
    const s = yScale([8, 12], { w: 300, h: 240, top: 0, bottom: 0 });
    const g = candleGeom(c, 300, s);
    expect(g[0].bodyW).toBeCloseTo(60);
    expect(g[1].height).toBe(1);
    expect(g.map((x) => x.up)).toEqual([true, true, false]);
    expect(g[2].wickBottom).toBeGreaterThan(g[2].top + g[2].height);
    const many = candleGeom(Array.from({ length: 300 }, (_, i) => [String(i), 1, 2, 0, 1] as Candle), 300, s);
    expect(many[0].bodyW).toBe(2);
  });

  test('ticks and labels', () => {
    expect(valueTicks([3, 9, 6])).toEqual([9, 6, 3]);
    expect(timeTicks(63)).toEqual([0, 21, 41, 62]);
    expect(timeTicks(2)).toEqual([0, 1]);
    expect(timeLabel('2026-11-09', '3M', 'fr')).toBe('9 nov.');
    expect(timeLabel('2026-01-05', '1Y', 'fr')).toBe('2026');
    expect(timeLabel('2026-07-05', '1Y', 'en')).toBe('Jul');
    expect(timeLabel('2024-03-01', '5Y', 'fr')).toBe('2024');
    expect(scrubDate('2026-08-12', 'day', 'fr')).toBe('mercredi 12 août 2026');
    expect(scrubDate('2026-11-01', 'month', 'en')).toBe('November 2026');
  });

  test('range change and summary numbers', () => {
    const ch = rangeChange(A['5Y'].candles);
    expect(ch?.first).toBe(474.96);
    expect(ch?.pct).toBeCloseTo((728.78 / 474.96 - 1) * 100);
    expect(rangeChange([['a', 1, 1, 1, 1]])).toBeNull();
    expect(canShowCandles(A['3M'])).toBe(true);
    expect(canShowCandles({ ...A['3M'], stats: { ...A['3M'].stats, freshness: 'monthly' } })).toBe(false);
  });

  test('Ma position: unrealised = value − cost, realised kept, closed line with a gain still shown', () => {
    const v = positionView(A['3M'].my_position);
    expect(v?.unrealised).toBe(366510 - 338235);
    expect(v?.unrealisedPct).toBeCloseTo(8.36, 1);
    expect(v?.realised).toBe(9313);
    expect(positionView({ qty: 0, currency: 'USD', cost_minor: 0, avg_cost_minor: null, realised_minor: 500 })?.unrealised).toBeNull();
    expect(positionView({ qty: 0, currency: 'USD', cost_minor: 0, avg_cost_minor: null, realised_minor: 0 })).toBeNull();
    expect(positionView(null)).toBeNull();
  });
});

describe('P3 add trade', () => {
  const base: TradeInput = {
    side: 'buy', instrument: { id: 'SPY', name: 'S&P 500', class: 'etf', currency: 'USD', proxy_of: 'S&P 500' },
    date: '2026-11-30', qtyText: '5', priceText: '733,02', feesText: '', currency: 'USD', held: 5,
  };

  test('decimals typed with "," or "."', () => {
    expect(parseDecimal('733,02', 2)).toBe(733.02);
    expect(parseDecimal('1 234,5', 2)).toBe(1234.5);
    expect(parseDecimal('1,234.5', 2)).toBe(1234.5);
    expect(parseDecimal('0.0125', 8)).toBe(0.0125);
    expect(parseDecimal('1,234', 2)).toBeNull(); // 3 decimals for a 2-decimal field
    expect(parseDecimal('abc', 2)).toBeNull();
    expect(parseDecimal('', 2)).toBeNull();
    expect(cleanDecimal('12a,5,6', 2)).toBe('12,56');
    expect(cleanDecimal(',5', 2)).toBe('0,5');
    expect(cleanDecimal('17000,5', 0)).toBe('170005');
  });

  test('minor units, total, currency choice', () => {
    expect(toMinor(733.02, 'USD')).toBe(73302);
    expect(toMinor(17000, 'XOF')).toBe(17000);
    expect(tradeTotal('buy', 5, 73302, 100)).toBe(366610);
    expect(tradeTotal('sell', 5, 73302, 100)).toBe(366410);
    expect(tradeTotal('buy', null, 73302, 0)).toBeNull();
    expect(priceCurrency({ currency: 'USD' }, null, 'XOF')).toBe('USD');
    expect(priceCurrency({ currency: 'GBP' }, null, 'XOF')).toBe('XOF');
    expect(priceCurrency({ currency: 'USD' }, 'EUR', 'XOF')).toBe('EUR');
  });

  test('validation: required, future date, sale > held (B18 §2)', () => {
    expect(validateTrade(base, '2026-11-30')).toEqual({});
    const e = validateTrade({ ...base, instrument: null, qtyText: '', priceText: '' }, '2026-11-30');
    expect(e).toEqual({ instrument: 'required', qty: 'required', price: 'required' });
    expect(firstError(e)).toBe('instrument');
    expect(validateTrade({ ...base, date: '2026-12-02' }, '2026-11-30').date).toBe('future');
    expect(validateTrade({ ...base, side: 'sell', qtyText: '6' }, '2026-11-30').qty).toBe('held');
    expect(validateTrade({ ...base, side: 'sell', qtyText: '5' }, '2026-11-30').qty).toBeUndefined();
    expect(validateTrade({ ...base, qtyText: '0' }, '2026-11-30').qty).toBe('invalid');
    expect(validateTrade({ ...base, feesText: '1,234' }, '2026-11-30').fees).toBe('invalid');
  });

  test('outbox args', () => {
    expect(tradeArgs('t1', { ...base, feesText: '1' })).toEqual({
      id: 't1', instrument_id: 'SPY', side: 'buy', trade_date: '2026-11-30', quantity: 5, price_minor: 73302, currency: 'USD', fees_minor: 100,
    });
  });
});
