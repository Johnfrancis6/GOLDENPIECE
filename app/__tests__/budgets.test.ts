import { memoryDb } from './nodeDb';
import { migrate, wipe } from '../src/lib/db/schema';
import { SyncEngine } from '../src/lib/sync';
import { Tree } from '../src/lib/categories';
import { buildSpending, type Agg } from '../src/lib/spending';
import { budgetState, budgetableRoots, buildBudgets, groupDigits, parseAmount, type BudgetDef } from '../src/lib/budgets';

type Call = { name: string; args: Record<string, unknown> };
const bd = (id: string, category_id: string, amount: number): BudgetDef => ({ id, category_id, amount, row_version: 1, pending: 0 });
const a = (category_id: string | null, dir: 'CRDT' | 'DBIT', amt: number): Agg => ({ category_id, dir, amt, n: 1 });

async function setup(answer: (c: Call) => unknown = () => ({ results: [] })) {
  const db = memoryDb();
  await migrate(db);
  const calls: Call[] = [];
  const rpc = async (name: string, args: Record<string, unknown> = {}) => { calls.push({ name, args }); return answer({ name, args }) as never; };
  const eng = new SyncEngine(db, rpc, () => 1_000);
  return { db, eng, store: eng.budgets, calls };
}
const applyAll = (c: Call) => (c.name === 'apply_mutations'
  ? { results: (c.args.p_items as { client_id: string }[]).map((x) => ({ client_id: x.client_id, status: 'applied', result: {} })) }
  : null);

describe('buildBudgets (B6: spent = S5 by_category of the root, highest % first)', () => {
  const tree = new Tree('fr');
  const s = buildSpending({ y: 2026, mo: 11 }, false, [
    a('income.salary', 'CRDT', 500_000), a('groceries.market', 'DBIT', 60_000), a('groceries.supermarket', 'DBIT', 58_000),
    a('restaurant', 'DBIT', 28_000), a('transport.taxi', 'DBIT', 40_000), a('savings', 'DBIT', 90_000), a(null, 'DBIT', 5_000),
  ], [], [], tree);
  const v = buildBudgets([bd('t', 'transport', 100_000), bd('g', 'groceries', 130_000), bd('r', 'restaurant', 25_000), bd('h', 'health', 10_000)], s);

  it('sums sub-categories into the budgeted root, 0 for a category without spending', () => {
    expect(Object.fromEntries(v.rows.map((r) => [r.category_id, r.spent]))).toEqual({ groceries: 118_000, restaurant: 28_000, transport: 40_000, health: 0 });
  });
  it('percent rounded, state ok / near / over, left negative when over', () => {
    expect(v.rows.map((r) => [r.category_id, r.pct, r.state, r.left])).toEqual([
      ['restaurant', 112, 'over', -3_000], ['groceries', 91, 'near', 12_000], ['transport', 40, 'ok', 60_000], ['health', 0, 'ok', 10_000]]);
  });
  it('totals for the hero', () => {
    expect([v.spent, v.budgeted, v.left]).toEqual([186_000, 265_000, 79_000]);
  });
  it('no spending payload: all rows at 0 %', () => {
    expect(buildBudgets([bd('g', 'groceries', 1000)], null).rows[0]).toMatchObject({ spent: 0, pct: 0, state: 'ok' });
  });
  it('C17 thresholds: 80 is near, 100 is near, 101 is over', () => {
    expect([79, 80, 100, 101].map(budgetState)).toEqual(['ok', 'near', 'near', 'over']);
  });
  it('budgetable roots: no income, no savings, no category already budgeted (except the one edited)', () => {
    const r = budgetableRoots(tree, [bd('g', 'groceries', 1)]);
    expect(r).not.toContain('income');
    expect(r).not.toContain('savings');
    expect(r).not.toContain('groceries');
    expect(r).toContain('transport');
    expect(budgetableRoots(tree, [bd('g', 'groceries', 1)], 'groceries')).toContain('groceries');
  });
});

describe('amount field', () => {
  it('groups digits with narrow no-break spaces, drops leading zeros and non-digits', () => {
    expect(groupDigits('0130000')).toBe('130 000');
    expect(groupDigits('1 2a3')).toBe('123');
    expect(groupDigits('')).toBe('');
  });
  it('parses whole units; empty / 0 / too large → null', () => {
    expect(parseAmount('130 000')).toBe(130_000);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('10000000000000')).toBeNull();
  });
});

describe('BudgetStore (offline-first, outbox → apply_mutations)', () => {
  it('create, edit and delete are local at once and queued with the API.md args', async () => {
    const { store, eng } = await setup();
    const id = await store.upsert({ category_id: 'groceries', amount: 130_000 });
    expect(await store.list()).toEqual([{ id, category_id: 'groceries', amount: 130_000, row_version: 1, pending: 1 }]);
    await store.upsert({ id, category_id: 'groceries', amount: 150_000, row_version: 1 });
    await store.remove(id);
    expect(await store.list()).toEqual([]);
    const out = await eng.pending();
    expect(out.map((o) => o.rpc)).toEqual(['upsert_budget', 'upsert_budget', 'delete_budget']);
    expect(JSON.parse(out[0].args)).toEqual({ id, category_id: 'groceries', amount: 130_000, base_version: null });
    expect(JSON.parse(out[1].args)).toMatchObject({ amount: 150_000, base_version: 1 });
    expect(JSON.parse(out[2].args)).toEqual({ id });
  });
  it('server copy keeps pending rows while queued, then wins once the outbox is empty', async () => {
    const { store, eng } = await setup((c) => applyAll(c) ?? { etag: 'e1', not_modified: false,
      data: { items: [{ id: 'srv1', category_id: 'transport', amount: 50_000, recurring: true, row_version: 3 },
        { id: 'ovr', category_id: 'leisure', amount: 9_000, recurring: false, row_version: 1 }] } });
    const mine = await store.upsert({ category_id: 'groceries', amount: 1_000 });
    await store.applyServer([{ id: 'srv1', category_id: 'transport', amount: 50_000, row_version: 3 }]);
    expect((await store.list()).map((b) => b.id).sort()).toEqual([mine, 'srv1'].sort());
    await eng.replay();
    await store.syncServer();
    // the app's own budget was not echoed by this fake server: server copy wins; month overrides are not kept locally
    expect(await store.list()).toEqual([{ id: 'srv1', category_id: 'transport', amount: 50_000, row_version: 3, pending: 0 }]);
  });
  it('get_budgets goes through the etag cache', async () => {
    const { store, calls } = await setup(() => ({ etag: 'e2', not_modified: false, data: { items: [] } }));
    await store.syncServer();
    await store.syncServer();
    expect(calls.filter((c) => c.name === 'get_budgets').map((c) => c.args.p_etag)).toEqual([null, 'e2']);
  });
  it('local schema v3 wipe clears budgets', async () => {
    const { db, store } = await setup();
    await store.upsert({ category_id: 'groceries', amount: 1 });
    await wipe(db);
    expect(await store.list()).toEqual([]);
  });
});
