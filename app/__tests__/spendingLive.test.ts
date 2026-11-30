/**
 * B7.4 parity check, live data: the app's local `get_spending` / `get_flows`
 * (src/lib/spending.ts on the SQLite cache) against the server RPCs for the
 * same demo user. Runs only with LIVE_SPENDING_JSON = a capture made by
 * fetching sync_transactions + get_spending + get_flows (CHAIN_LOG B7.4).
 */
import { readFileSync } from 'node:fs';
import { memoryDb } from './nodeDb';
import { migrate } from '../src/lib/db/schema';
import { SyncEngine } from '../src/lib/sync';
import { Tree } from '../src/lib/categories';
import { buildFlows, loadSpending, ymParse } from '../src/lib/spending';

const file = process.env.LIVE_SPENDING_JSON;
const run = file ? it : it.skip;

run('local spending equals the server for every captured month', async () => {
  const cap = JSON.parse(readFileSync(file!, 'utf8'));
  const db = memoryDb();
  await migrate(db);
  const eng = new SyncEngine(db, (async (n: string) => (n === 'sync_transactions'
    ? { items: cap.items, next_cursor: 'z|z', has_more: false } : {})) as never);
  await eng.syncTransactions();
  const tree = new Tree('fr');
  const r2 = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);
  for (const [m, v] of Object.entries<{ spending: any; flows: any }>(cap.months)) {
    const s = await loadSpending(db, ymParse(m), cap.tz, new Date(), tree);
    const srv = v.spending;
    expect({ m, spent: s.spent, income: s.income, fixed: s.fixed, ops: s.ops, unc: s.uncategorised_count, prev: s.prev_spent })
      .toEqual({ m, spent: srv.spent, income: srv.income, fixed: srv.fixed, ops: srv.ops, unc: srv.uncategorised_count, prev: srv.prev_spent });
    expect(s.by_category.map((c) => [c.category_id, c.spent, c.prev_month, r2(c.change_pct)]))
      .toEqual(srv.by_category.map((c: any) => [c.category_id, c.spent, c.prev_month, r2(c.change_pct === null ? null : Number(c.change_pct))]));
    for (const k of ['savings_rate', 'reste_a_vivre', 'fixed_share', 'mom_change'] as const) {
      const sv = srv.indicators[k];
      expect([m, k, r2(s.indicators[k])]).toEqual([m, k, r2(sv === null ? null : Number(sv))]);
    }
    const f = buildFlows(s);
    const local = Object.fromEntries([...f.sources.map((n) => [`${n.id}>hub`, n.amount]), ...f.uses.map((n) => [`hub>${n.id}`, n.amount])]);
    const server = Object.fromEntries(v.flows.links.map((l: any) => [`${l.source}>${l.target}`, l.value]));
    expect([m, local]).toEqual([m, server]);
  }
});
