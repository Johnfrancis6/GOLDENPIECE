import {
  barLength, betaOf, betaWord, bestWorst, customError, ddTicks, deepest, dirOf, exposureRows, figure, g7Rows, level, minimumFor, minusDays,
  noQuoted, okValue, pctOf, peakBefore, pointsOf, scaleKindOf, scalePos, typeThreshold, validThreshold, type Contribution, type Risk,
} from '../src/lib/risk';
import riskFx from '../src/dev/risk.fixture.json';

const R = riskFx as unknown as Risk;
const NN = ' ';

describe('P8 risk helpers', () => {
  it('reads figures and the insufficient state', () => {
    expect(okValue(figure(R, 'vol_ann'))).toBeCloseTo(0.211, 3);
    expect(okValue({ ...figure(R, 'beta')!, status: 'insufficient' })).toBeNull();
    expect(okValue(null)).toBeNull();
    expect(minimumFor('vol_ann', R.minimums)).toBe(60);
    expect(minimumFor('var95_1m', R.minimums)).toBe(250);
    expect(minimumFor('beta', R.minimums)).toBe(120);
    expect(noQuoted(R)).toBe(false);
    expect(noQuoted({ ...R, figures: R.figures.map((f) => ({ ...f, status: 'insufficient' as const })), drawdown: [] })).toBe(true);
  });

  it('places the B12 neutral scale (thresholds b12 §3, boundaries in the middle level, clamped axis)', () => {
    expect(level('vol', 9.9)).toBe('low');
    expect(level('vol', 10)).toBe('mid');
    expect(level('vol', 20)).toBe('mid');
    expect(level('vol', 21)).toBe('high');
    expect(level('drawdown', -18.6)).toBe('mid');
    expect(level('var1d', 1.6)).toBe('mid');
    expect(level('var1m', 4)).toBe('low');
    expect(scalePos('vol', 15)).toBeCloseTo(0.5);
    expect(scalePos('drawdown', -60)).toBe(1);
    expect(scaleKindOf('beta')).toBeNull();
    expect(scaleKindOf('cvar95_1d')).toBe('var1d');
  });

  it('formats percents, beta and points (U+2212, French spaces)', () => {
    expect(pctOf(0.2111, 'fr')).toBe(`21${NN}%`);
    expect(pctOf(0.0744, 'fr')).toBe(`7,4${NN}%`);
    expect(pctOf(-0.166, 'fr')).toBe(`−17${NN}%`);
    expect(pctOf(-0.166, 'en', 1)).toBe('−16.6%');
    expect(betaOf(0.82, 'fr')).toBe('0,82');
    expect(betaOf(1.234, 'en')).toBe('1.23');
    expect(betaWord(0.82)).toBe('less');
    expect(betaWord(1)).toBe('same');
    expect(betaWord(1.3)).toBe('more');
    expect(pointsOf(0.128313, 'fr')).toBe(`+12,8${NN}pts`);
    expect(pointsOf(-0.0701, 'en')).toBe(`−7.0${NN}pts`);
    expect(pointsOf(0.0001, 'fr')).toBe(`0${NN}pt`);
    expect(dirOf(0.0004)).toBe(0);
    expect(dirOf(-0.01)).toBe(-1);
  });

  it('finds the deepest fall, its peak and round axis ticks', () => {
    const dd: [string, number][] = [['2026-01-01', 0], ['2026-02-01', -0.05], ['2026-03-01', 0], ['2026-03-15', -0.186], ['2026-05-01', -0.02]];
    expect(deepest(dd)).toEqual({ d: '2026-03-15', v: -0.186 });
    expect(peakBefore(dd, '2026-03-15')).toBe('2026-03-01');
    expect(ddTicks(-0.186)).toEqual([0, -0.1, -0.2]);
    expect(ddTicks(-0.03)).toEqual([0, -0.02, -0.04]);
    expect(ddTicks(0)).toEqual([0]);
    expect(deepest(R.drawdown)?.v).toBeCloseTo(-0.16, 2); // thinned series: slightly above the figure (−16,6 %)
  });

  it('types and checks the concentration threshold (5-100 %)', () => {
    expect(typeThreshold('2', '5')).toBe('25');
    expect(typeThreshold('10', '0')).toBe('100');
    expect(typeThreshold('100', '1')).toBe('100');
    expect(typeThreshold('25', 'del')).toBe('2');
    expect(typeThreshold('0', '7')).toBe('7');
    expect(validThreshold('4')).toBeNull();
    expect(validThreshold('5')).toBe(5);
    expect(validThreshold('100')).toBe(100);
    expect(validThreshold('')).toBeNull();
  });

  it('merges exposure classes (etf + index proxy = Fonds, accounts apart) and sorts', () => {
    const r = { ...R, exposures: { class: [
      { key: 'etf', share: 0.2, value_ref: 200 }, { key: 'index_proxy', share: 0.15, value_ref: 150 },
      { key: 'cash', share: 0.4, value_ref: 400 }, { key: 'crypto', share: 0.25, value_ref: 250 }, { key: 'momo', share: 0, value_ref: 0 },
    ] } };
    expect(exposureRows(r, 'class')).toEqual([
      { key: 'cash', share: 0.4, value_ref: 400 }, { key: 'funds', share: 0.35, value_ref: 350 }, { key: 'crypto', share: 0.25, value_ref: 250 },
    ]);
    expect(exposureRows(R, 'currency')[0].key).toBe('XOF');
    expect(exposureRows({ ...R, exposures: null }, 'class')).toEqual([]);
  });
});

describe('P9 performance helpers', () => {
  const c = (key: string, v: number | null): Contribution => ({ key, name: key, avg_weight: null, return_local: null, return_ref: null, contribution: v, currency_effect: null });

  it('sorts G7 rows, keeps 6 + "Autres" (largest moves kept), drops null contributions', () => {
    const few = g7Rows([c('a', -0.01), c('b', 0.04), c('n', null), c('z', 0)], (x) => x.key);
    expect(few.map((x) => x.key)).toEqual(['b', 'z', 'a']);
    const many = g7Rows([0.05, 0.04, 0.001, 0.002, -0.0005, -0.03, -0.02, 0.03, -0.01].map((v, i) => c(`k${i}`, v)), (x) => x.key);
    expect(many).toHaveLength(7);
    const other = many.find((x) => x.other)!;
    expect(other.value).toBeCloseTo(0.001 + 0.002 - 0.0005, 6);
    expect(many.filter((x) => !x.other).map((x) => x.key)).toEqual(['k0', 'k1', 'k7', 'k8', 'k6', 'k5']);
    expect(many.map((x) => x.value)).toEqual([...many.map((x) => x.value)].sort((a, b) => b - a));
  });

  it('measures bars from the centre axis and names the best / worst', () => {
    expect(barLength(0.02, 0.04, 160)).toBe(80);
    expect(barLength(-0.04, 0.04, 160)).toBe(160);
    expect(barLength(0, 0, 160)).toBe(0);
    const rows = g7Rows([c('a', 0.04), c('b', -0.01), c('c', 0.01)], (x) => x.key);
    expect(bestWorst(rows)).toEqual({ best: rows[0], worst: rows[2] });
    expect(bestWorst(g7Rows([c('a', 0.01)], (x) => x.key)).worst).toBeNull();
  });

  it('checks the custom period (order, future, ≤ 731 days)', () => {
    expect(customError('2026-01-01', '2026-11-30', '2026-12-01')).toBeNull();
    expect(customError('2026-11-30', '2026-11-30', '2026-12-01')).toBe('order');
    expect(customError('2026-01-01', '2026-12-02', '2026-12-01')).toBe('future');
    expect(customError('2024-11-01', '2026-11-30', '2026-12-01')).toBe('long');
    expect(customError('2024-11-29', '2026-11-30', '2026-12-01')).toBeNull();
    expect(minusDays('2026-03-01', 1)).toBe('2026-02-28');
  });
});
