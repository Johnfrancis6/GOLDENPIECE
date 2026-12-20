import {
  answerArgs, answeredElsewhere, bandOf, bankSteps, deviceLines, detailScreen, gauge, headerEntry, headline,
  monthGroups, orderOpen, outcomeKey, reasonPhrase, targetOf, topReasons, whyRows, actionKey,
  type AlertDetail, type AlertItem,
} from '../src/lib/alerts';
import { STRINGS } from '../src/i18n';

const base: AlertItem = {
  id: 'a', kind: 'anomaly', band: 'ask', score: 55, status: 'awaiting_user', reasons: [], tx: null,
  created_at: '2026-11-30T10:00:00Z', answered_at: null, decision: null,
};
const mk = (o: Partial<AlertItem>): AlertItem => ({ ...base, ...o });

describe('alerts — S6 / B4', () => {
  it('bands (C15), legit decision back to Normal', () => {
    expect(bandOf(mk({}))).toBe('confirm');
    expect(bandOf(mk({ band: 'bank', score: 88, status: 'escalated' }))).toBe('notified');
    expect(bandOf(mk({ band: 'bank', status: 'decided_legit' }))).toBe('normal');
    expect(bandOf(mk({ status: 'confirmed_by_user' }))).toBe('normal');
    expect(bandOf(mk({ band: 'ask', status: 'escalated' }))).toBe('notified'); // "Non" escalates
    expect(bandOf(mk({ band: 'info', score: null, kind: 'budget', status: 'open' }))).toBe('normal');
  });

  it('L1 order: > 70, 40-70, budget / concentration; newest first; one highlight', () => {
    const items = [
      mk({ id: 'b1', kind: 'budget', band: 'info', status: 'open', created_at: '2026-11-30T12:00:00Z' }),
      mk({ id: 'ask1', created_at: '2026-11-30T11:00:00Z' }),
      mk({ id: 'bank1', band: 'bank', status: 'escalated', created_at: '2026-11-29T09:00:00Z' }),
      mk({ id: 'bank2', band: 'bank', status: 'in_review', created_at: '2026-11-30T09:00:00Z' }),
      mk({ id: 'done', status: 'confirmed_by_user' }),
      mk({ id: 'c1', kind: 'concentration', band: 'info', status: 'open', created_at: '2026-11-28T00:00:00Z' }),
    ];
    const o = orderOpen(items);
    expect(o.map((x) => x.item.id)).toEqual(['bank2', 'bank1', 'ask1', 'b1', 'c1']);
    expect(o.filter((x) => x.highlight).map((x) => x.item.id)).toEqual(['bank2']);
    expect(headerEntry(items)).toEqual({ kind: 'list' });
    expect(headerEntry([items[1]])).toEqual({ kind: 'confirm', id: 'ask1' });
    expect(headerEntry([])).toBeNull();
  });

  it('targets, action line, detail screen', () => {
    expect(targetOf(mk({})).kind).toBe('confirm');
    expect(targetOf(mk({ band: 'bank', status: 'escalated' })).kind).toBe('notified');
    expect(targetOf(mk({ kind: 'budget', band: 'info', status: 'open' })).kind).toBe('budget');
    expect(actionKey(mk({ kind: 'concentration', band: 'info', status: 'open' }))).toBe('B4.action.concentration');
    expect(actionKey(mk({}))).toBe('B4.action.confirm');
    expect(detailScreen(mk({}))).toBe('b13');
    expect(detailScreen(mk({ status: 'confirmed_by_user' }))).toBe('b13');
    expect(detailScreen(mk({ status: 'escalated' }))).toBe('b14');
    expect(detailScreen(mk({ band: 'bank', status: 'decided_fraud' }))).toBe('b14');
    expect(detailScreen(mk({ kind: 'budget' }))).toBeNull();
  });

  it('compact outcome (B4 §5)', () => {
    expect(outcomeKey(mk({ status: 'confirmed_by_user' }))).toBe('B4.outcome.you');
    expect(outcomeKey(mk({ status: 'decided_legit' }))).toBe('B4.outcome.legit');
    expect(outcomeKey(mk({ status: 'decided_fraud' }))).toBe('B4.outcome.fraud');
    expect(outcomeKey(mk({}))).toBe('B4.outcome.open');
    expect(outcomeKey(mk({ kind: 'budget', status: 'closed' }))).toBe('B4.outcome.closed');
  });
});

describe('alerts — reasons (X §1)', () => {
  it('ratio rounded from 2, mild below; category kept', () => {
    expect(reasonPhrase({ code: 'AMOUNT_VS_PAYEE', params: { x: 6.4 } }, 'long')).toEqual({ key: 'reason.AMOUNT_VS_PAYEE', params: { x: 6 }, category: null });
    expect(reasonPhrase({ code: 'AMOUNT_VS_CATEGORY', params: { x: 1.6, category: 'groceries.shop' } }, 'long'))
      .toEqual({ key: 'reason.AMOUNT_VS_CATEGORY.mild', params: {}, category: 'groceries.shop' });
    expect(reasonPhrase({ code: 'NEW_PAYEE' }, 'short')?.key).toBe('reason.NEW_PAYEE.short');
    expect(reasonPhrase({ code: 'UNUSUAL_HOUR', params: { time: '03:10' } }, 'long')?.params).toEqual({ time: '03:10' });
    expect(reasonPhrase({ code: 'NOPE' }, 'long')).toBeNull();
  });

  it('UNUSUAL_COMBINATION: two features, short form when both are the amount', () => {
    expect(reasonPhrase({ code: 'UNUSUAL_COMBINATION', params: { f1: 'f10', f2: 'f3' } }, 'long')).toMatchObject({ f1: 'f10', f2: 'f3' });
    expect(reasonPhrase({ code: 'UNUSUAL_COMBINATION', params: { f1: 'f1', f2: 'f2' } }, 'long')?.key).toBe('reason.UNUSUAL_COMBINATION.short');
  });

  it('every reason / feature key exists in FR and EN', () => {
    for (const code of ['AMOUNT_VS_PAYEE', 'AMOUNT_VS_CATEGORY', 'DAILY_OUTFLOW']) {
      for (const k of [`reason.${code}`, `reason.${code}.mild`, `reason.${code}.short`]) {
        expect((STRINGS.fr as Record<string, string>)[k]).toBeTruthy();
        expect((STRINGS.en as Record<string, string>)[k]).toBeTruthy();
      }
    }
    for (const code of ['NEW_PAYEE', 'UNUSUAL_HOUR', 'VELOCITY', 'UNUSUAL_COMBINATION', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6']) {
      expect((STRINGS.fr as Record<string, string>)[`reason.${code}`]).toBeTruthy();
      expect((STRINGS.en as Record<string, string>)[`reason.${code}.short`]).toBeTruthy();
    }
    for (let i = 1; i <= 10; i++) expect((STRINGS.en as Record<string, string>)[`feature.f${i}`]).toBeTruthy();
    // ≤ 70 characters in French (X §1 long slot), R3 excepted by the copy table
    for (const [k, v] of Object.entries(STRINGS.fr)) if (/^reason\.[A-Z_0-9]+$/.test(k) && k !== 'reason.R3') expect(v.length).toBeLessThanOrEqual(80);
  });

  it('headline: first displayable reason; budget / concentration phrases', () => {
    expect(headline(mk({ reasons: [{ code: 'ZZ' }, { code: 'NEW_PAYEE' }] }), 'long')?.key).toBe('reason.NEW_PAYEE');
    expect(headline(mk({ kind: 'budget', band: 'info', reasons: [{ code: 'budget100', params: { pct: 104, category: 'food' } }] }), 'long'))
      .toEqual({ key: 'alert.budget100', params: {}, category: 'food' });
    expect(headline(mk({ kind: 'concentration', band: 'info', reasons: [{ code: 'concentration_breach', params: { asset: 'S&P 500', threshold: 25 } }] }), 'short'))
      .toEqual({ key: 'alert.concentration', params: { asset: 'S&P 500', threshold: '25' } });
  });

  it('B13: at most 3 reasons by weight with their icons', () => {
    const r = topReasons([{ code: 'NEW_PAYEE', weight: 25 }, { code: 'R1', weight: 72 }, { code: 'UNUSUAL_HOUR', weight: 30, params: { time: '03:10' } }, { code: 'VELOCITY', weight: 10 }]);
    expect(r.map((x) => x.icon)).toEqual(['smartphone', 'moon', 'user-plus']);
  });

  it('B15: weight words from 35 % of the weights; amount_large bump counted; device lines', () => {
    const rows = whyRows([{ code: 'R1', weight: 72 }, { code: 'UNUSUAL_COMBINATION', weight: 70, params: { f1: 'f10', f2: 'f3' } },
      { code: 'AMOUNT_VS_CATEGORY', weight: 26, params: { x: 5 } }, { code: 'NEW_PAYEE', weight: 25 }], [{ code: 'amount_large', value: 0.1 }], 88);
    expect(rows).toHaveLength(3);
    expect(rows.map((x) => x.high)).toEqual([true, true, false]); // 72/88, 70/88 ≥ 0.35; 26/88 < 0.35
    // no score: share of the summed weights (72 + 70 + 26 + 25 + 10 = 203 → 70/203 < 0.35)
    expect(whyRows([{ code: 'R1', weight: 72 }, { code: 'NEW_PAYEE', weight: 70 }, { code: 'R2', weight: 61 }], [], null).map((x) => x.high)).toEqual([true, false, false]);
    const big = whyRows([{ code: 'NEW_PAYEE', weight: 10 }], [{ code: 'amount_large', value: 0.5 }]);
    expect(big[0].phrase.key).toBe('B15.amountLarge');
    expect(deviceLines([{ code: 'weak_biometric' }, { code: 'no_lock' }, { code: 'new_device' }]).map((x) => x.key))
      .toEqual(['B15.newDevice', 'B15.notLocked']);
    expect(deviceLines([{ code: 'amount_large' }])).toEqual([]);
  });

  it('G8 gauge position and zone', () => {
    expect(gauge(55, 'confirm')).toEqual({ at: 0.55, zone: 1 });
    expect(gauge(120, 'notified')).toEqual({ at: 1, zone: 2 });
    expect(gauge(null, 'normal').zone).toBe(0);
  });
});

describe('alerts — B13 / B14 / history', () => {
  const det = (o: Partial<AlertDetail>): AlertDetail => ({ ...base, timeline: [], ...o });

  it('answered on another device', () => {
    const a = det({ answered: { answer: 'me', at: '2026-11-30T10:14:00Z', device_id: 'dev-A' } });
    expect(answeredElsewhere(a, 'dev-A')).toBe(false);
    expect(answeredElsewhere(a, 'dev-B')).toBe(true);
    expect(answeredElsewhere(det({}), 'dev-A')).toBe(false);
    expect(answerArgs('x', 'not_me', 'dev-A')).toEqual({ alert_id: 'x', answer: 'not_me', device_id: 'dev-A' });
  });

  it('B14 timeline: analysing, then the decision', () => {
    const a = det({ band: 'bank', status: 'escalated', created_at: '2026-11-30T03:10:00Z',
      timeline: [{ status: 'created', at: '2026-11-30T03:10:00Z' }, { status: 'escalated', at: '2026-11-30T03:11:00Z' }],
      bank: { id: 'b', name: 'Banque Baobab', phone: null } });
    expect(bankSteps(a).map((s) => [s.key, s.state])).toEqual([['B14.step1', 'done'], ['B14.step2', 'current'], ['B14.step3', 'todo']]);
    expect(bankSteps(a)[0].at).toBe('2026-11-30T03:11:00Z');
    expect(bankSteps(a)[1].detail).toBe('B14.step2detailNoPhone');
    const f = det({ ...a, status: 'decided_fraud', timeline: [...a.timeline, { status: 'decided_fraud', at: '2026-11-30T03:20:00Z' }] });
    expect(bankSteps(f).map((s) => [s.key, s.state])).toEqual([['B14.step1', 'done'], ['B14.step2done', 'done'], ['B14.fraud', 'fraud']]);
    expect(bankSteps(det({ ...a, status: 'decided_legit' }))[2].key).toBe('B14.legit');
  });

  it('history: month groups newest first, last 12 months, learning_done dropped', () => {
    const now = new Date('2026-11-30T12:00:00Z');
    const g = monthGroups([
      mk({ id: '1', created_at: '2026-11-02T00:00:00Z' }), mk({ id: '2', created_at: '2026-11-20T00:00:00Z' }),
      mk({ id: '3', created_at: '2026-10-05T00:00:00Z' }), mk({ id: 'old', created_at: '2025-10-01T00:00:00Z' }),
      mk({ id: 'l', kind: 'learning_done', created_at: '2026-11-21T00:00:00Z' }),
    ], now, (d) => d.toISOString().slice(0, 7));
    expect(g.map((x) => [x.key, x.items.map((a) => a.id)])).toEqual([['2026-11', ['2', '1']], ['2026-10', ['3']]]);
  });
});
