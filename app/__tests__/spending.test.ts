import { readFileSync } from 'node:fs';
import { memoryDb } from './nodeDb';
import { migrate } from '../src/lib/db/schema';
import { SyncEngine } from '../src/lib/sync';
import { Tree } from '../src/lib/categories';
import {
  FIXED_CHARGE_IDS, availableMonths, barRows, buildFlows, buildSpending, deMonth, layoutSankey, loadSpending, localToUtc, monthBounds,
  monthList, monthName, ribbon, topShare, ymAdd, ymKey, type Agg,
} from '../src/lib/spending';

const tree = new Tree('fr');
const a = (category_id: string | null, dir: 'CRDT' | 'DBIT', amt: number, n = 1): Agg => ({ category_id, dir, amt, n });

describe('months', () => {
  it('adds months across years', () => {
    expect(ymKey(ymAdd({ y: 2026, mo: 1 }, -1))).toBe('2025-12');
    expect(ymKey(ymAdd({ y: 2026, mo: 11 }, 2))).toBe('2027-01');
  });
  it('local month bounds in Dakar (UTC) and Paris (UTC+1 in November)', () => {
    expect(monthBounds({ y: 2026, mo: 11 }, 'Africa/Dakar')).toEqual(['2026-11-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z']);
    expect(monthBounds({ y: 2026, mo: 11 }, 'Europe/Paris')).toEqual(['2026-10-31T23:00:00.000Z', '2026-11-30T23:00:00.000Z']);
    // offset change inside the month (Paris, end of October: UTC+2 → UTC+1)
    expect(localToUtc(2026, 10, 1, 'Europe/Paris').toISOString()).toBe('2026-09-30T22:00:00.000Z');
  });
  it('month list from the oldest operation, newest first, capped at 12', () => {
    expect(monthList({ y: 2026, mo: 9 }, { y: 2026, mo: 11 }).map(ymKey)).toEqual(['2026-11', '2026-10', '2026-09']);
    expect(monthList(null, { y: 2026, mo: 11 }).map(ymKey)).toEqual(['2026-11']);
    expect(monthList({ y: 2020, mo: 1 }, { y: 2026, mo: 11 })).toHaveLength(12);
  });
  it('names and FR elision', () => {
    expect(monthName({ y: 2026, mo: 10 }, 'fr')).toBe('octobre');
    expect(monthName({ y: 2025, mo: 12 }, 'en', 2026)).toBe('December 2025');
    expect(deMonth('octobre')).toBe("d'octobre");
    expect(deMonth('novembre')).toBe('de novembre');
    expect(deMonth('août')).toBe("d'août");
  });
  it('fixed-charge ids mirror ref.categories.is_fixed_charge in the seed', () => {
    const sql = readFileSync(`${__dirname}/../../supabase/migrations/20261124000700_ref_seed.sql`, 'utf8');
    const seeded = [...sql.matchAll(/\('([a-z_.]+)','[a-z_]+','[^']*(?:''[^']*)*','[^']*(?:''[^']*)*','[a-z0-9-]+',true,/g)].map((m) => m[1]);
    expect(seeded.sort()).toEqual([...FIXED_CHARGE_IDS].sort());
  });
});

describe('get_spending computed locally', () => {
  const cur = [
    a('housing.rent', 'DBIT', 200_000), a('groceries.market', 'DBIT', 60_000, 10), a('groceries', 'DBIT', 58_000, 8),
    a('transport.taxi', 'DBIT', 40_000, 12), a('bills.electricity', 'DBIT', 30_000), a(null, 'DBIT', 20_000, 3),
    a('savings.tontine', 'DBIT', 50_000), a('transfers.internal', 'DBIT', 100_000), a('transfers.family', 'DBIT', 25_000),
    a('income.salary', 'CRDT', 520_000), a('income.business', 'CRDT', 130_000, 2), a(null, 'CRDT', 15_000), a('transfers.internal', 'CRDT', 100_000),
  ];
  const prev = [a('housing.rent', 'DBIT', 200_000), a('groceries', 'DBIT', 103_000, 9), a('leisure.outings', 'DBIT', 30_000)];
  const s = buildSpending({ y: 2026, mo: 11 }, false, cur, prev, prev.slice(0, 2), tree);

  it('spent excludes savings and internal transfers, includes the uncategorised', () => {
    expect(s.spent).toBe(200_000 + 118_000 + 40_000 + 30_000 + 20_000 + 25_000);
    expect(s.uncategorised_count).toBe(3);
    expect(s.income).toBe(650_000);
    expect(s.fixed).toBe(230_000);
  });
  it('by top-level category, spent descending, vs the whole previous month', () => {
    expect(s.by_category.map((c) => c.category_id)).toEqual(['housing', 'groceries', 'transport', 'bills', 'transfers']);
    const g = s.by_category[1];
    expect(g.prev_month).toBe(103_000);
    expect(g.change_pct).toBeCloseTo(14.56, 1);
    expect(s.by_category[2].change_pct).toBeNull(); // nothing last month → no % (division by 0)
  });
  it('indicators (savings rate, reste à vivre, fixed share, change at the same date)', () => {
    expect(s.indicators.savings_rate).toBeCloseTo(((650_000 - s.spent) / 650_000) * 100, 6);
    expect(s.indicators.reste_a_vivre).toBe(650_000 - 230_000);
    expect(s.indicators.fixed_share).toBeCloseTo(35.38, 1);
    expect(s.indicators.mom_change).toBeCloseTo(((s.spent - 303_000) / 303_000) * 100, 6);
  });
  it('no income → null figures (Données insuffisantes); no previous month → no change', () => {
    const n = buildSpending({ y: 2026, mo: 11 }, false, [a('groceries', 'DBIT', 1000)], [], [], tree);
    expect(n.indicators).toEqual({ savings_rate: null, reste_a_vivre: null, fixed_share: null, mom_change: null });
    expect(n.prev_spent).toBeNull();
  });
  it('hero sentence: the two largest categories', () => {
    expect(topShare(s)).toEqual({ a: 'housing', b: 'groceries', pct: Math.round((318_000 / s.spent) * 100) });
    expect(topShare(buildSpending({ y: 2026, mo: 11 }, false, [a('groceries', 'DBIT', 1000)], [], [], tree))).toBeNull();
  });
});

describe('G3 rows', () => {
  const many = ['housing', 'groceries', 'transport', 'bills', 'health', 'education', 'leisure', 'restaurant', 'other']
    .map((id, i) => a(`${id}`, 'DBIT', 100_000 - i * 10_000));
  const s = buildSpending({ y: 2026, mo: 11 }, false, many, [a('restaurant', 'DBIT', 5_000), a('other', 'DBIT', 1_000)], [], tree);
  it('top 6 + Autres (the rest, the "Autres" category included), expandable', () => {
    const r = barRows(s, false);
    expect(r.collapsible).toBe(true);
    expect(r.total).toBe(9);
    expect(r.rows.map((x) => x.id)).toEqual(['housing', 'groceries', 'transport', 'bills', 'health', 'education', '__others']);
    expect(r.rows[6].spent).toBe(40_000 + 30_000 + 20_000);
    expect(r.rows[6].prev).toBe(6_000);
    expect(r.rows[6].others).toEqual(['leisure', 'restaurant', 'other']);
    expect(barRows(s, true).rows).toHaveLength(9);
  });
  it('≤ 7 categories: no Autres row, no button', () => {
    const r = barRows(buildSpending({ y: 2026, mo: 11 }, false, many.slice(0, 7), [], [], tree), false);
    expect(r.collapsible).toBe(false);
    expect(r.rows).toHaveLength(7);
  });
});

describe('G5 flows and layout', () => {
  const cur = [
    a('income.salary', 'CRDT', 520_000), a('income.business', 'CRDT', 130_000),
    a('housing', 'DBIT', 200_000), a('groceries', 'DBIT', 118_000), a('transport', 'DBIT', 60_000), a('bills', 'DBIT', 50_000),
    a('health', 'DBIT', 40_000), a('leisure', 'DBIT', 30_000), a('restaurant', 'DBIT', 25_000), a(null, 'DBIT', 35_000),
  ];
  it('one hub: sources → uses, rest in Autres, the gap in Épargne', () => {
    const f = buildFlows(buildSpending({ y: 2026, mo: 11 }, false, cur, [], [], tree));
    expect(f.sources.map((n) => n.id)).toEqual(['income.salary', 'income.business']);
    expect(f.uses.map((n) => n.id)).toEqual(['housing', 'groceries', 'transport', 'bills', 'health', 'leisure', '__others', '__savings']);
    expect(f.uses.find((n) => n.id === '__others')!.amount).toBe(60_000);
    expect(f.uses.find((n) => n.id === '__savings')!.amount).toBe(650_000 - 558_000);
    expect(f.sources.reduce((x, n) => x + n.amount, 0)).toBe(f.uses.reduce((x, n) => x + n.amount, 0));
  });
  it('overspend: an Épargne source carries the gap, no Épargne use', () => {
    const f = buildFlows(buildSpending({ y: 2026, mo: 11 }, false, [a('income.salary', 'CRDT', 100_000), a('housing', 'DBIT', 148_000)], [], [], tree));
    expect(f.overspend).toBe(48_000);
    expect(f.sources.map((n) => n.id)).toEqual(['income.salary', '__fromSavings']);
    expect(f.uses.map((n) => n.id)).toEqual(['housing']);
  });
  it('more than 6 sources → "Autres revenus"', () => {
    const srcs = ['income.salary', 'income.business', 'income.transfer_in', 'income.other', 'income', 'u1', 'u2'];
    const t2 = new Tree('fr', [{ id: 'u1', parent_id: 'income', name: 'Loyers', badge: null, hidden: 0 }, { id: 'u2', parent_id: 'income', name: 'Tontine', badge: null, hidden: 0 }]);
    const f = buildFlows(buildSpending({ y: 2026, mo: 11 }, false, srcs.map((id, i) => a(id, 'CRDT', 70_000 - i * 1000)), [], [], t2));
    expect(f.sources).toHaveLength(6);
    expect(f.sources[5].id).toBe('__otherIncome');
  });
  it('layout: slots ≥ 34, hub = 340 dp, bands conserve the hub', () => {
    const L = layoutSankey(buildFlows(buildSpending({ y: 2026, mo: 11 }, false, cur, [], [], tree)));
    for (const p of [...L.sources, ...L.uses]) {
      expect(p.slotH).toBeGreaterThanOrEqual(34);
      expect(p.y).toBeGreaterThanOrEqual(p.slotY);
    }
    expect(L.hubH).toBeCloseTo(340, 6);
    expect(L.height).toBeGreaterThanOrEqual(340);
    const sumS = L.sources.reduce((x, p) => x + p.h, 0);
    const sumU = L.uses.reduce((x, p) => x + p.h, 0);
    expect(Math.abs(sumS - sumU)).toBeLessThan(0.01);
    expect(L.hubH).toBeCloseTo(sumS, 6);
    // uses stack top → bottom on the hub without overlap
    for (let i = 1; i < L.uses.length; i++) expect(L.uses[i].bandY).toBeCloseTo(L.uses[i - 1].bandY + L.uses[i - 1].h, 6);
    expect(ribbon(0, 0, 10, 50, 20, 10)).toMatch(/^M0\.00,0\.00C25\.00,0\.00 25\.00,20\.00 50\.00,20\.00L50\.00,30\.00/);
  });
});

describe('on the local cache (node:sqlite)', () => {
  it('loadSpending + availableMonths through the real sync engine', async () => {
    const db = memoryDb();
    await migrate(db);
    const row = (i: number, ts: string, dir: 'CRDT' | 'DBIT', amt: number, cat: string | null, status = 'BOOK') => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, account_id: 'a1', booking_ts: ts, status, cdt_dbt_ind: dir,
      amount: { m: amt, c: 'XOF' }, amount_ref: amt, label: 'X', cp_name: 'Y', category_id: cat, category_source: 'rule',
      op_type: null, alert_id: null, row_version: 1, updated_at: `2026-11-20T00:00:${String(i).padStart(2, '0')}Z`,
    });
    const rows = [
      row(1, '2026-11-03T10:00:00Z', 'CRDT', 650_000, 'income.salary'),
      row(2, '2026-11-05T10:00:00Z', 'DBIT', 200_000, 'housing.rent'),
      row(3, '2026-11-20T10:00:00Z', 'DBIT', 18_000, 'groceries.market'),
      row(4, '2026-11-21T10:00:00Z', 'DBIT', 99_000, 'groceries.market', 'RJCT'),
      row(5, '2026-10-04T10:00:00Z', 'DBIT', 10_000, 'groceries.market'),
      row(6, '2026-10-25T10:00:00Z', 'DBIT', 10_000, 'groceries.market'),
      row(7, '2026-09-30T23:30:00Z', 'DBIT', 1_000, null),
    ];
    const eng = new SyncEngine(db, async (name) => (name === 'sync_transactions' ? { items: rows, next_cursor: 'z|z', has_more: false } : {}) as never, () => 1);
    await eng.syncTransactions();
    const now = new Date('2026-11-22T12:00:00Z');
    const s = await loadSpending(db, { y: 2026, mo: 11 }, 'Africa/Dakar', now, tree);
    expect(s.spent).toBe(218_000);
    expect(s.closed).toBe(false);
    expect(s.prev_spent).toBe(20_000);
    // same date: October 1-22 → 10 000 only
    expect(s.indicators.mom_change).toBeCloseTo(((218_000 - 10_000) / 10_000) * 100, 6);
    const oct = await loadSpending(db, { y: 2026, mo: 10 }, 'Africa/Dakar', now, tree);
    expect(oct.closed).toBe(true);
    expect(oct.indicators.mom_change).toBeCloseTo(((20_000 - 1_000) / 1_000) * 100, 6);
    // 23:30 UTC on Sept 30 is October 1 in Paris
    expect((await loadSpending(db, { y: 2026, mo: 10 }, 'Europe/Paris', now, tree)).uncategorised_count).toBe(1);
    expect((await availableMonths(db, 'Africa/Dakar', now)).map(ymKey)).toEqual(['2026-11', '2026-10', '2026-09']);
  });
});
