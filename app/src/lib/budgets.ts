/**
 * Budgets (B7.5, S5 D3 / B6 / B18): recurring monthly amounts per top-level
 * spending category. Offline-first like categories (ARCHITECTURE §8.3): the
 * local row changes at once, the outbox carries `upsert_budget` / `delete_budget`
 * to `apply_mutations`, and `get_budgets` (server copy) replaces the rows that
 * are not waiting in the outbox.
 *
 * "Spent" = the S5 by_category spent of the category (same definitions as
 * get_spending, get_budgets and the server's 80 / 100 % alerts).
 */
import type { Db } from './db/types';
import type { SyncEngine } from './sync';
import type { Spending } from './spending';
import type { Tree } from './categories';
import { uuidv7 } from './uuid';

export type BudgetDef = { id: string; category_id: string; amount: number; row_version: number; pending: number };
export type BudgetState = 'ok' | 'near' | 'over';
export type BudgetRow = { id: string; category_id: string; amount: number; spent: number; left: number; pct: number; state: BudgetState; row_version: number };
export type BudgetView = { rows: BudgetRow[]; spent: number; budgeted: number; left: number };

/** Categories that cannot carry a budget (money in, money put aside). */
export const NOT_BUDGETABLE = new Set(['income', 'savings']);
export const MAX_BUDGET = 1_000_000_000_000;

/** Top-level categories a new budget can use (not income / savings, not already budgeted). */
export function budgetableRoots(tree: Tree, defs: { id: string; category_id: string }[], keep?: string): string[] {
  const used = new Set(defs.map((d) => d.category_id));
  return tree.roots().map((r) => r.id).filter((id) => !NOT_BUDGETABLE.has(id) && (id === keep || !used.has(id)));
}

/** B6 §1: percentage = round(spent / budgeted × 100); ok < 80, near 80-100, over > 100 (C17). */
export function budgetState(pct: number): BudgetState {
  return pct > 100 ? 'over' : pct >= 80 ? 'near' : 'ok';
}

/** D3 rows for a month: highest percentage first (B6 §4), totals for the hero. */
export function buildBudgets(defs: BudgetDef[], s: Spending | null): BudgetView {
  const spentOf = new Map((s?.by_category ?? []).map((c) => [c.category_id, c.spent]));
  const rows = defs.map((d) => {
    const spent = spentOf.get(d.category_id) ?? 0;
    const pct = Math.round((spent * 100) / d.amount);
    return { id: d.id, category_id: d.category_id, amount: d.amount, spent, left: d.amount - spent, pct, state: budgetState(pct), row_version: d.row_version };
  }).sort((a, b) => b.spent / b.amount - a.spent / a.amount || a.category_id.localeCompare(b.category_id));
  const spent = rows.reduce((x, r) => x + r.spent, 0);
  const budgeted = rows.reduce((x, r) => x + r.amount, 0);
  return { rows, spent, budgeted, left: budgeted - spent };
}

/** Digits typed in the amount field → whole units (XOF / XAF have no decimals); null when empty or out of range. */
export function parseAmount(text: string): number | null {
  const digits = text.replace(/\D/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return n > 0 && n <= MAX_BUDGET ? n : null;
}

/** Amount field display: thousands separated by narrow no-break spaces (as C5). */
export function groupDigits(text: string): string {
  const d = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 13);
  return d.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

type ServerItem = { id: string; category_id: string; amount: number; recurring?: boolean; row_version: number };

export class BudgetStore {
  constructor(private db: Db, private engine: SyncEngine) {}

  /** Live budgets (deleted ones hidden while their deletion waits in the outbox). */
  list(): Promise<BudgetDef[]> {
    return this.db.getAllAsync<BudgetDef>('select id, category_id, amount, row_version, pending from budgets where deleted = 0 order by category_id');
  }

  async upsert(b: { id?: string; category_id: string; amount: number; row_version?: number }): Promise<string> {
    const id = b.id ?? uuidv7(Date.now());
    await this.engine.enqueue('upsert_budget', { id, category_id: b.category_id, amount: b.amount, base_version: b.id ? b.row_version ?? null : null });
    await this.db.runAsync(
      `insert into budgets (id, category_id, amount, row_version, pending, deleted) values (?, ?, ?, ?, 1, 0)
       on conflict (id) do update set category_id = excluded.category_id, amount = excluded.amount, pending = 1, deleted = 0`,
      id, b.category_id, b.amount, b.row_version ?? 1);
    this.engine.touch();
    return id;
  }

  async remove(id: string): Promise<void> {
    await this.engine.enqueue('delete_budget', { id });
    await this.db.runAsync('update budgets set deleted = 1, pending = 1 where id = ?', id);
    this.engine.touch();
  }

  private async queued(): Promise<number> {
    const r = await this.db.getFirstAsync<{ n: number }>(
      "select count(*) as n from outbox where state = 'queued' and rpc in ('upsert_budget', 'delete_budget')");
    return Number(r?.n ?? 0);
  }

  /** `get_budgets` (current month, etag-cached) → local copy. Errors are left to the caller. */
  async syncServer(): Promise<void> {
    const r = await this.engine.refresh<{ items?: ServerItem[] }>('get_budgets');
    if (r.data) await this.applyServer(r.data.items ?? []);
  }

  /** Server rows replace the settled local ones; once nothing is queued, every local row is settled (server wins). */
  async applyServer(items: ServerItem[]): Promise<void> {
    const settled = (await this.queued()) === 0;
    await this.db.withTransactionAsync(async () => {
      if (settled) await this.db.runAsync('update budgets set pending = 0 where pending <> 0');
      await this.db.runAsync('delete from budgets where pending = 0');
      for (const b of items.filter((x) => x.recurring !== false)) {
        await this.db.runAsync(
          'insert into budgets (id, category_id, amount, row_version, pending, deleted) values (?, ?, ?, ?, 0, 0) on conflict (id) do nothing',
          b.id, b.category_id, b.amount, b.row_version);
      }
    });
    this.engine.touch();
  }
}
