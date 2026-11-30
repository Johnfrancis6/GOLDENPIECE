import {
  GROUP_ORDER, attributionKeys, changeText, formatPrice, isStale, latestAsOf, orderedGroups, priceDecimals, quoteDir, spokenPrice, subtitle,
  type Markets, type Quote,
} from '../src/lib/markets';
import { formatChangePct, formatDate } from '../src/lib/format';
import fixture from '../src/dev/markets.fixture.json';

const N = ' ', S = ' ';
const NOW = Date.UTC(2026, 10, 30, 19, 20);
const m = fixture as unknown as Markets;
const q = (id: string) => m.groups.flatMap((g) => g.items).find((x) => x.instrument_id === id) as Quote;
const base: Quote = { instrument_id: 'X', name: 'X', class: 'etf', currency: 'USD', unit: null, price: 571.2, change_pct: 0, change_30d_pct: 1.8, spark_30d: [1, 2], as_of: '2026-11-30T19:00:00Z', freshness: 'delayed', proxy_of: null };

describe('B9 price formats', () => {
  it('matches the validated examples', () => {
    expect(formatPrice(base, 'fr')).toBe(`571,20${S}$`);
    expect(formatPrice({ ...base, price: 2650, class: 'commodity', unit: 'oz' }, 'fr')).toBe(`2${N}650${S}$/oz`);
    expect(formatPrice({ ...base, price: 8120, class: 'commodity', unit: 't' }, 'fr')).toBe(`8${N}120${S}$/t`);
    expect(formatPrice({ ...base, price: 655.957, class: 'fx', currency: 'XOF', freshness: 'peg' }, 'fr')).toBe(`655,957${S}F`);
    expect(formatPrice({ ...base, price: 73.4, class: 'commodity', unit: 'bbl' }, 'fr')).toBe(`73,40${S}$/b`);
    expect(formatPrice({ ...base, price: 52.8, currency: 'EUR' }, 'fr')).toBe(`52,80${S}€`);
    expect(formatPrice({ ...base, price: 232.41, class: 'index' }, 'fr')).toBe('232,41');
  });
  it('EN puts $ and € first, F after; small prices keep 4 decimals', () => {
    expect(formatPrice({ ...base, price: 2650, unit: 'oz' }, 'en')).toBe('$2,650/oz');
    expect(formatPrice({ ...base, price: 602.398, currency: 'XOF', class: 'fx', freshness: 'daily' }, 'en')).toBe(`602.40${S}F`);
    expect(formatPrice({ ...base, price: 0.057725 }, 'en')).toBe('$0.0577');
    expect(priceDecimals({ price: 1.08891, freshness: 'delayed' })).toBe(2);
    expect(formatPrice({ ...base, price: 1.08891, class: 'fx' }, 'fr')).toBe(`1,0889${S}$`);
    expect(formatPrice({ ...base, price: 1370.58, currency: 'NGN' }, 'en')).toBe('₦1,371');
  });
});

describe('change and direction (G2 / F6)', () => {
  it('flat when it rounds to 0,0 %', () => {
    expect(quoteDir(0.04)).toBe(0);
    expect(quoteDir(-0.05)).toBe(0); // −0,05 rounds to 0,0 like formatChangePct
    expect(quoteDir(-0.06)).toBe(-1);
    expect(quoteDir(null)).toBe(0);
    expect(changeText({ change_30d_pct: 0.02 }, 'fr')).toBe(formatChangePct(0, 'fr'));
    expect(changeText({ change_30d_pct: -2.91 }, 'fr')).toBe(formatChangePct(-2.9, 'fr'));
    expect(changeText({ change_30d_pct: null }, 'fr')).toBeNull();
  });
});

describe('subtitles', () => {
  it('proxy, monthly, peg; plain rows have none', () => {
    expect(subtitle(q('SPY'), NOW, 'Africa/Dakar', 'fr')).toEqual({ kind: 'proxy', ticker: 'SPY', of: 'S&P 500' });
    expect(subtitle(q('COCOA'), NOW, 'Africa/Dakar', 'fr')).toEqual({ kind: 'monthly' });
    expect(subtitle(q('EURXOF'), NOW, 'Africa/Dakar', 'fr')).toEqual({ kind: 'peg' });
    expect(subtitle(q('BTC'), NOW, 'Africa/Dakar', 'fr')).toBeNull();
    expect(subtitle(q('XAU'), NOW, 'Africa/Dakar', 'fr')).toBeNull();
  });
  it('stale beyond 7 days says the date (monthly and peg never stale)', () => {
    const later = NOW + 9 * 86_400_000;
    expect(isStale(q('BRENT'), NOW)).toBe(false);
    expect(subtitle(q('BRENT'), later, 'Africa/Dakar', 'fr')).toEqual({ kind: 'stale', date: formatDate(new Date('2026-11-24T00:00:00Z'), 'Africa/Dakar', 'fr') });
    expect(isStale(q('COCOA'), later)).toBe(false);
    expect(isStale(q('EURXOF'), later + 86_400_000 * 30)).toBe(false);
  });
});

describe('payload helpers', () => {
  it('groups in the S4 order, empty groups dropped', () => {
    expect(orderedGroups(m).map((g) => g.key)).toEqual(GROUP_ORDER);
    expect(orderedGroups({ groups: [{ key: 'crypto', items: [] }, { key: 'fx', items: [base] }], attributions: [] }).map((g) => g.key)).toEqual(['fx']);
  });
  it('freshness uses delayed quotes only; attributions de-duplicated', () => {
    expect(latestAsOf(m)! >= '2026-11-30').toBe(true);
    expect(latestAsOf({ groups: [{ key: 'agri', items: [q('COCOA')] }], attributions: [] })).toBeNull();
    expect(attributionKeys({ groups: [], attributions: ['attr.peg', 'attr.fred', 'attr.peg'] })).toEqual(['fred', 'peg']);
  });
  it('spoken price for TalkBack', () => {
    expect(spokenPrice({ ...base, price: 2650, unit: 'oz' }, 'fr')).toBe("2 650 dollars l'once");
    expect(spokenPrice(base, 'en')).toBe('571.20 dollars');
  });
});
