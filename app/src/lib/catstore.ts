/**
 * Local side of categories and rules (B7.2, ARCHITECTURE §8.3 offline-first):
 * every change is written to SQLite first (the screen updates at once), then
 * queued in the outbox for `apply_mutations`:
 *   set_category {tx_id, category_id, base_version, apply_to_similar, similar_ids, create_rule, rule?}
 *   upsert_rule {id, field, type, pattern, category_id} · delete_rule {id}
 *   upsert_category {id, parent_id, name, badge, hidden}
 * Category changes stay on top of synced rows (`tx_pending`) until the server answers.
 */
import type { Db } from './db/types';
import type { SyncEngine, TxRow } from './sync';
import { uuidv7 } from './uuid';
import { proposeRule, setUserCats, similarKey, type Rule, type Tree, type UserCat } from './categories';

export type Similar = { count: number; ids: string[]; sample: TxRow[] };
export type MonthStat = { ops: number; spentMinor: number };

export class CategoryStore {
  constructor(private db: Db, private engine: SyncEngine, private now: () => number = Date.now) {}

  /** User categories (also published app-wide for names and badges). */
  async users(): Promise<UserCat[]> {
    const rows = await this.db.getAllAsync<UserCat>('select id, parent_id, name, badge, hidden from user_categories order by name');
    setUserCats(rows);
    return rows;
  }

  rules(): Promise<Rule[]> {
    return this.db.getAllAsync<Rule>('select * from rules order by created_at, id');
  }

  async isPending(txId: string): Promise<boolean> {
    return !!(await this.db.getFirstAsync<{ n: number }>('select 1 as n from tx_pending where tx_id = ?', txId));
  }

  getTx(id: string): Promise<TxRow | null> {
    return this.db.getFirstAsync<TxRow>('select * from transactions where id = ?', id);
  }

  /** Other operations with the same label, whose category is not `categoryId` (B22 §5), newest first. */
  async similar(tx: TxRow, categoryId: string): Promise<Similar> {
    const key = similarKey(tx);
    if (!key) return { count: 0, ids: [], sample: [] };
    const like = `%${key.replace(/[%_]/g, '')}%`;
    // SQL narrows (ASCII case-insensitive), JS folds accents exactly
    const rows = await this.db.getAllAsync<TxRow>(
      `select * from transactions where id <> ? and status <> 'RJCT' and coalesce(category_id, '') <> ?
         and (lower(coalesce(cp_name, '')) like ? or lower(coalesce(label, '')) like ? or 1 = ?)
       order by booking_ts desc, id desc`,
      tx.id, categoryId, like, like, /[^\x00-\x7f]/.test(tx.cp_name || tx.label || '') ? 1 : 0);
    const hits = rows.filter((r) => similarKey(r) === key);
    return { count: hits.length, ids: hits.map((r) => r.id), sample: hits.slice(0, 3) };
  }

  /**
   * A4: change one operation's category (and optionally the similar ones, and a rule).
   * Returns the number of operations changed and the rule id when one was created.
   */
  async setCategory(tx: TxRow, categoryId: string, o: { similarIds?: string[]; createRule?: boolean } = {}): Promise<{ updated: number; ruleId: string | null }> {
    const ids = [tx.id, ...(o.similarIds ?? [])];
    const rule = o.createRule ? { id: uuidv7(this.now()), ...proposeRule(tx, categoryId) } : null;
    const clientId = await this.engine.enqueue('set_category', {
      tx_id: tx.id, category_id: categoryId, base_version: tx.row_version,
      apply_to_similar: ids.length > 1, similar_ids: o.similarIds ?? [], create_rule: !!rule,
      rule: rule ? { id: rule.id, field: rule.field, type: rule.type, pattern: rule.pattern } : null,
    });
    await this.db.withTransactionAsync(async () => {
      for (const id of ids) {
        await this.db.runAsync(
          `insert into tx_pending (tx_id, client_id, category_id, old_category_id, old_source)
             select id, ?, ?, category_id, category_source from transactions where id = ?
           on conflict (tx_id) do update set client_id = excluded.client_id, category_id = excluded.category_id`,
          clientId, categoryId, id);
      }
      await this.engine.overlayPending();
      if (rule) {
        await this.db.runAsync(
          `insert into rules (id, field, type, pattern, category_id, source, created_at, pending) values (?, ?, ?, ?, ?, 'user', ?, 1)`,
          rule.id, rule.field, rule.type, rule.pattern, rule.category_id, this.now());
      }
    });
    this.engine.touch();
    return { updated: ids.length, ruleId: rule?.id ?? null };
  }

  async upsertRule(r: { id?: string; pattern: string; category_id: string; field?: Rule['field']; type?: Rule['type'] }): Promise<string> {
    const id = r.id ?? uuidv7(this.now());
    const pattern = r.pattern.replace(/\s+/g, ' ').trim().toUpperCase();
    const field = r.field ?? 'remittance';
    const type = r.type ?? 'contains';
    await this.engine.enqueue('upsert_rule', { id, field, type, pattern, category_id: r.category_id });
    await this.db.runAsync(
      `insert into rules (id, field, type, pattern, category_id, source, created_at, pending) values (?, ?, ?, ?, ?, 'user', ?, 1)
       on conflict (id) do update set pattern = excluded.pattern, category_id = excluded.category_id, field = excluded.field,
         type = excluded.type, pending = 1`,
      id, field, type, pattern, r.category_id, this.now());
    this.engine.touch();
    return id;
  }

  async deleteRule(id: string): Promise<void> {
    await this.engine.enqueue('delete_rule', { id });
    await this.db.runAsync('delete from rules where id = ?', id);
    this.engine.touch();
  }

  async upsertCategory(c: { id?: string; parent_id: string | null; name: string; badge?: string | null }): Promise<string> {
    // user category ids are 'u:<uuid>' as on the server (core.transactions.category_id)
    const id = c.id ?? `u:${uuidv7(this.now())}`;
    const name = c.name.replace(/\s+/g, ' ').trim();
    await this.engine.enqueue('upsert_category', { id, parent_id: c.parent_id, name, badge: c.badge ?? null, hidden: false });
    await this.db.runAsync(
      `insert into user_categories (id, parent_id, name, badge, hidden, pending) values (?, ?, ?, ?, 0, 1)
       on conflict (id) do update set name = excluded.name, badge = excluded.badge, parent_id = excluded.parent_id, pending = 1`,
      id, c.parent_id, name, c.badge ?? null);
    this.engine.touch();
    return id;
  }

  /** Hide a user category; its operations (and its sub-categories') go to the parent, or "Autres". Returns how many moved. */
  async deleteCategory(id: string, tree: Tree): Promise<number> {
    const node = tree.node(id);
    if (!node?.isUser) return 0;
    const target = node.parent ?? 'other';
    const fam = tree.family(id);
    const marks = fam.map(() => '?').join(',');
    await this.engine.enqueue('upsert_category', { id, parent_id: node.parent, name: node.name, badge: null, hidden: true, move_to: target });
    let moved = 0;
    await this.db.withTransactionAsync(async () => {
      const r = await this.db.runAsync(`update transactions set category_id = ?, category_source = 'user' where category_id in (${marks})`, target, ...fam);
      moved = r.changes;
      await this.db.runAsync(`update tx_pending set category_id = ? where category_id in (${marks})`, target, ...fam);
      await this.db.runAsync(`update rules set category_id = ? where category_id in (${marks})`, target, ...fam);
      await this.db.runAsync(`update user_categories set hidden = 1, pending = 1 where id in (${marks})`, ...fam);
    });
    this.engine.touch();
    return moved;
  }

  /** All operations filed in these categories (delete confirmation text). */
  async countOps(ids: string[]): Promise<number> {
    if (!ids.length) return 0;
    const r = await this.db.getFirstAsync<{ n: number }>(
      `select count(*) as n from transactions where category_id in (${ids.map(() => '?').join(',')})`, ...ids);
    return Number(r?.n ?? 0);
  }

  /** Operations and money out per category id in [from, to) (booking_ts ISO strings). */
  async monthStats(from: string, to: string): Promise<Map<string, MonthStat>> {
    const rows = await this.db.getAllAsync<{ category_id: string | null; n: number; out: number }>(
      `select category_id, count(*) as n,
         coalesce(sum(case when cdt_dbt_ind = 'DBIT' then coalesce(amount_ref, amount_minor) else 0 end), 0) as out
       from transactions where status <> 'RJCT' and booking_ts >= ? and booking_ts < ? group by category_id`, from, to);
    return new Map(rows.map((r) => [r.category_id ?? '', { ops: Number(r.n), spentMinor: Number(r.out) }]));
  }

  /** Category mutations still waiting in the outbox (their local rows stay marked pending). */
  private async queuedCatMutations(): Promise<number> {
    const r = await this.db.getFirstAsync<{ n: number }>(
      `select count(*) as n from outbox where state = 'queued' and rpc in ('set_category', 'upsert_rule', 'delete_rule', 'upsert_category')`);
    return Number(r?.n ?? 0);
  }

  /** `get_categories` (etag-cached) → local copy. Errors are left to the caller. */
  async syncServer(): Promise<void> {
    const r = await this.engine.refresh<Parameters<CategoryStore['applyServer']>[0]>('get_categories');
    if (r.data) await this.applyServer(r.data);
  }

  /**
   * Server copy (`get_categories`) replaces local rows that are not waiting in the outbox.
   * When no category mutation is queued any more, every local row is settled and the server copy wins.
   */
  async applyServer(p: { tree?: { id: string; parent_id: string | null; name: string; icon?: string | null; is_user: boolean; hidden?: boolean }[];
    rules?: { id: string; field: Rule['field']; type: Rule['type']; pattern: string; category_id: string; source: Rule['source'] }[] }): Promise<void> {
    const settled = (await this.queuedCatMutations()) === 0;
    await this.db.withTransactionAsync(async () => {
      if (settled) {
        await this.db.runAsync('update user_categories set pending = 0 where pending <> 0');
        await this.db.runAsync('update rules set pending = 0 where pending <> 0');
      }
      if (p.tree) {
        await this.db.runAsync('delete from user_categories where pending = 0');
        for (const c of p.tree.filter((x) => x.is_user)) {
          await this.db.runAsync(
            `insert into user_categories (id, parent_id, name, badge, hidden, pending) values (?, ?, ?, ?, ?, 0) on conflict (id) do nothing`,
            c.id, c.parent_id, c.name, c.icon ?? null, c.hidden ? 1 : 0);
        }
      }
      if (p.rules) {
        await this.db.runAsync('delete from rules where pending = 0');
        for (const r of p.rules.filter((x) => x.source !== 'keyword')) {
          await this.db.runAsync(
            `insert into rules (id, field, type, pattern, category_id, source, created_at, pending) values (?, ?, ?, ?, ?, ?, 0, 0) on conflict (id) do nothing`,
            r.id, r.field, r.type, r.pattern, r.category_id, r.source);
        }
      }
    });
    this.engine.touch();
  }
}
