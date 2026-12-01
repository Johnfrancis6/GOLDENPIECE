/**
 * S5 Spending data (B7.3), computed on the local SQLite cache in the shape of
 * API.md §2.6 `get_spending` / `get_flows` (not routed server-side yet: the
 * Supabase token is dead, CHAIN_LOG B9.5). Pure parts are tested; the same
 * rules go into the SQL RPCs when they are built:
 *  - spent  = money out (DBIT), every category except Épargne (savings) and
 *             internal transfers (own accounts), uncategorised included;
 *  - income = money in (CRDT) filed under Revenus (income family);
 *  - fixed  = money out in the fixed-charge categories (ref.categories.is_fixed_charge);
 *  - amounts in the reference currency (`amount_ref`, else the row amount).
 */
import type { Db } from './db/types';
import { zoned, type Lang } from './format';
import type { Tree } from './categories';

/** Mirror of `ref.categories.is_fixed_charge = true` (ref_seed migration; a test checks it). */
export const FIXED_CHARGE_IDS = [
  'housing.rent', 'bills.electricity', 'bills.water', 'bills.internet', 'bills.tv',
  'health.insurance', 'education.school_fees', 'leisure.subscriptions',
];
const EXCLUDED_OUT = new Set(['savings', 'transfers.internal']);
/** G3 / G5: top N categories, the rest summed into "Autres". */
export const TOP = 6;

// ── months ──────────────────────────────────────────────────────────────────
export type Ym = { y: number; mo: number };
export const ymKey = (m: Ym) => `${m.y}-${String(m.mo).padStart(2, '0')}`;
export function ymParse(k: string): Ym {
  const [y, mo] = k.split('-').map(Number);
  return { y, mo };
}
export const ymAdd = (m: Ym, n: number): Ym => {
  const i = m.y * 12 + (m.mo - 1) + n;
  return { y: Math.floor(i / 12), mo: (i % 12) + 1 };
};
export const ymOf = (d: Date, tz: string): Ym => {
  const z = zoned(d, tz);
  return { y: z.y, mo: z.mo };
};

/** UTC instant of a local wall-clock time in `tz` (two passes: exact across offset changes). */
export function localToUtc(y: number, mo: number, d: number, tz: string, h = 0, mi = 0): Date {
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let t = want;
  for (let i = 0; i < 2; i++) {
    const z = zoned(new Date(t), tz);
    t += want - Date.UTC(z.y, z.mo - 1, z.d, z.h, z.mi);
  }
  return new Date(t);
}

/** Local month as [from, to) ISO instants. */
export function monthBounds(m: Ym, tz: string): [string, string] {
  const n = ymAdd(m, 1);
  return [localToUtc(m.y, m.mo, 1, tz).toISOString(), localToUtc(n.y, n.mo, 1, tz).toISOString()];
}

const MONTH_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "novembre" / "November" (+ year when not `thisYear`). */
export function monthName(m: Ym, lang: Lang, thisYear?: number): string {
  const n = (lang === 'fr' ? MONTH_FR : MONTH_EN)[m.mo - 1];
  return thisYear !== undefined && m.y !== thisYear ? `${n} ${m.y}` : n;
}
export const capitalise = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
/** FR elision for "Niveau d'octobre" / "de novembre", "par rapport à …". */
export const deMonth = (name: string) => (/^[aeiouyàâéèêëîïôöûü]/i.test(name) ? `d'${name}` : `de ${name}`);

// ── aggregates ──────────────────────────────────────────────────────────────
export type Agg = { category_id: string | null; dir: 'CRDT' | 'DBIT'; n: number; amt: number };

export async function aggregate(db: Db, from: string, to: string): Promise<Agg[]> {
  const rows = await db.getAllAsync<Agg>(
    `select category_id, cdt_dbt_ind as dir, count(*) as n, coalesce(sum(abs(coalesce(amount_ref, amount_minor))), 0) as amt
       from transactions where status <> 'RJCT' and booking_ts >= ? and booking_ts < ?
      group by category_id, cdt_dbt_ind`, from, to);
  return rows.map((r) => ({ ...r, n: Number(r.n), amt: Number(r.amt) }));
}

export type CatSpend = { category_id: string; spent: number; prev_month: number; change_pct: number | null };
export type IncomeSource = { id: string; amount: number };
export type Spending = {
  month: string;
  /** Month over (not the current one): freshness "Mois clos", no banner. */
  closed: boolean;
  ops: number;
  spent: number;
  income: number;
  fixed: number;
  /** Previous month's spending, whole month (G3 arrows; null = no operation that month). */
  prev_spent: number | null;
  uncategorised_count: number;
  /** Top-level categories with money out this month, `spent` descending (uncategorised excluded, G3 §6). */
  by_category: CatSpend[];
  income_sources: IncomeSource[];
  indicators: { savings_rate: number | null; reste_a_vivre: number | null; fixed_share: number | null; mom_change: number | null };
};

const isOut = (tree: Tree, id: string | null) => !id || (!EXCLUDED_OUT.has(id) && !EXCLUDED_OUT.has(tree.root(id) ?? ''));

type Sums = { spent: number; income: number; fixed: number; ops: number; uncat: number; byRoot: Map<string, number>; bySource: Map<string, number> };
export function sums(rows: Agg[], tree: Tree): Sums {
  const s: Sums = { spent: 0, income: 0, fixed: 0, ops: 0, uncat: 0, byRoot: new Map(), bySource: new Map() };
  for (const r of rows) {
    s.ops += r.n;
    if (r.dir === 'DBIT') {
      if (!isOut(tree, r.category_id)) continue;
      s.spent += r.amt;
      if (!r.category_id) { s.uncat += r.n; continue; }
      if (FIXED_CHARGE_IDS.includes(r.category_id)) s.fixed += r.amt;
      const root = tree.root(r.category_id) ?? 'other';
      s.byRoot.set(root, (s.byRoot.get(root) ?? 0) + r.amt);
    } else if (r.category_id && tree.root(r.category_id) === 'income') {
      s.income += r.amt;
      s.bySource.set(r.category_id, (s.bySource.get(r.category_id) ?? 0) + r.amt);
    }
  }
  return s;
}

const pct = (a: number, b: number) => (b > 0 ? ((a - b) / b) * 100 : null);

/**
 * One month from three aggregates: the month, the whole previous month, and
 * the previous month up to the same point (B7 "Évolution … à la même date";
 * equal to the whole previous month for a closed month).
 */
export function buildSpending(month: Ym, closed: boolean, cur: Agg[], prev: Agg[], prevToDate: Agg[], tree: Tree): Spending {
  const a = sums(cur, tree);
  const p = sums(prev, tree);
  const pd = sums(prevToDate, tree);
  const hasPrev = p.ops > 0;
  const by_category = [...a.byRoot.entries()].filter(([, v]) => v > 0)
    .map(([id, spent]) => {
      const pm = p.byRoot.get(id) ?? 0;
      return { category_id: id, spent, prev_month: pm, change_pct: hasPrev ? pct(spent, pm) : null };
    })
    .sort((x, y) => y.spent - x.spent || x.category_id.localeCompare(y.category_id));
  const income_sources = [...a.bySource.entries()].map(([id, amount]) => ({ id, amount }))
    .sort((x, y) => y.amount - x.amount || x.id.localeCompare(y.id));
  const inc = a.income;
  return {
    month: ymKey(month), closed, ops: a.ops, spent: a.spent, income: inc, fixed: a.fixed,
    prev_spent: hasPrev ? p.spent : null, uncategorised_count: a.uncat, by_category, income_sources,
    indicators: {
      savings_rate: inc > 0 ? ((inc - a.spent) / inc) * 100 : null,
      reste_a_vivre: inc > 0 ? inc - a.fixed : null,
      fixed_share: inc > 0 ? (a.fixed / inc) * 100 : null,
      mom_change: pd.ops > 0 && pd.spent > 0 ? pct(a.spent, pd.spent) : null,
    },
  };
}

/** Local computation of `get_spending(p_month)`. */
export async function loadSpending(db: Db, month: Ym, tz: string, now: Date, tree: Tree): Promise<Spending> {
  const [from, to] = monthBounds(month, tz);
  const [pFrom, pTo] = monthBounds(ymAdd(month, -1), tz);
  const closed = now.toISOString() >= to;
  const cut = closed ? pTo : new Date(Math.min(Date.parse(pFrom) + (now.getTime() - Date.parse(from)), Date.parse(pTo))).toISOString();
  const [cur, prev, prevToDate] = await Promise.all([aggregate(db, from, to), aggregate(db, pFrom, pTo), aggregate(db, pFrom, cut)]);
  return buildSpending(month, closed, cur, prev, prevToDate, tree);
}

/** Months the month pill offers: from the oldest local operation (≤ 12 back) to this month, newest first. */
export async function availableMonths(db: Db, tz: string, now: Date): Promise<Ym[]> {
  const r = await db.getFirstAsync<{ ts: string | null }>("select min(booking_ts) as ts from transactions where status <> 'RJCT'");
  return monthList(r?.ts ? ymOf(new Date(r.ts), tz) : null, ymOf(now, tz));
}
export function monthList(oldest: Ym | null, current: Ym, max = 12): Ym[] {
  const out: Ym[] = [current];
  for (let m = ymAdd(current, -1); out.length < max && oldest && ymKey(m) >= ymKey(oldest); m = ymAdd(m, -1)) out.push(m);
  return out;
}

// ── G3 rows ─────────────────────────────────────────────────────────────────
export type BarRow = { id: string; spent: number; prev: number; change: number | null; others?: string[] };

/** Top 6 + "Autres" (sum of the rest, `others` = their ids); all rows when ≤ 7 or expanded. */
export function barRows(s: Spending, expanded: boolean): { rows: BarRow[]; total: number; collapsible: boolean } {
  const all = s.by_category.map((c) => ({ id: c.category_id, spent: c.spent, prev: c.prev_month, change: c.change_pct }));
  const collapsible = all.length > TOP + 1;
  if (!collapsible || expanded) return { rows: all, total: all.length, collapsible };
  // the real "Autres" category always joins the summed "Autres" row (one row of that name)
  const head = all.filter((r) => r.id !== 'other').slice(0, TOP);
  const keep = new Set(head.map((r) => r.id));
  const rest = all.filter((r) => !keep.has(r.id));
  const spent = rest.reduce((a, r) => a + r.spent, 0);
  const prev = rest.reduce((a, r) => a + r.prev, 0);
  const other: BarRow = { id: '__others', spent, prev, change: s.prev_spent !== null && prev > 0 ? ((spent - prev) / prev) * 100 : null, others: rest.map((r) => r.id) };
  return { rows: [...head, other], total: all.length, collapsible };
}

/** Hero sentence (S5): the two largest categories and their share, or null (one category / none). */
export function topShare(s: Spending): { a: string; b: string; pct: number } | null {
  const [x, y] = s.by_category;
  if (!x || !y || s.spent <= 0) return null;
  return { a: x.category_id, b: y.category_id, pct: Math.round(((x.spent + y.spent) / s.spent) * 100) };
}

// ── G5 flows (get_flows shape) ──────────────────────────────────────────────
export type FlowNode = { id: string; kind: 'income' | 'category' | 'savings' | 'others'; amount: number; side: 'source' | 'use' };
export type Flows = { income: number; spent: number; sources: FlowNode[]; uses: FlowNode[]; overspend: number };

/**
 * One hub: sources → "Revenus" → uses (G5 §1). Uses = top 6 categories +
 * "Autres" (the rest and the uncategorised) + "Épargne" (income − spent).
 * Spending above income: an "Épargne" source carries the gap, no Épargne use.
 * At most 6 sources; the rest grouped "Autres revenus".
 */
export function buildFlows(s: Spending): Flows {
  let sources: FlowNode[] = s.income_sources.map((x) => ({ id: x.id, kind: 'income', amount: x.amount, side: 'source' }));
  if (sources.length > TOP) {
    const rest = sources.slice(TOP - 1).reduce((a, x) => a + x.amount, 0);
    sources = [...sources.slice(0, TOP - 1), { id: '__otherIncome', kind: 'income', amount: rest, side: 'source' }];
  }
  const cats = s.by_category;
  const top = cats.filter((c) => c.category_id !== 'other').slice(0, TOP);
  const rest = s.spent - top.reduce((a, c) => a + c.spent, 0); // the rest, "Autres" and the uncategorised
  const uses: FlowNode[] = top.map((c) => ({ id: c.category_id, kind: 'category', amount: c.spent, side: 'use' }));
  if (rest > 0) uses.push({ id: '__others', kind: 'others', amount: rest, side: 'use' });
  const saved = s.income - s.spent;
  if (saved > 0) uses.push({ id: '__savings', kind: 'savings', amount: saved, side: 'use' });
  if (saved < 0) sources.push({ id: '__fromSavings', kind: 'savings', amount: -saved, side: 'source' });
  return { income: s.income, spent: s.spent, sources, uses, overspend: Math.max(0, -saved) };
}

// ── G5 layout ───────────────────────────────────────────────────────────────
export type Placed = FlowNode & { y: number; h: number; slotY: number; slotH: number; bandY: number };
export type SankeyLayout = { height: number; hubY: number; hubH: number; sources: Placed[]; uses: Placed[]; scale: number };

/**
 * Node heights proportional to the amount (the hub, i.e. the larger side, is `fit` dp),
 * each node centred in a label slot ≥ `slot` dp, `gap` between slots; the hub
 * is the total, centred on the plot; bands stack on the hub in node order.
 */
export function layoutSankey(f: Flows, o: { fit?: number; slot?: number; gap?: number; top?: number } = {}): SankeyLayout {
  const fit = o.fit ?? 340, slot = o.slot ?? 34, gap = o.gap ?? 6, top = o.top ?? 4;
  const total = Math.max(f.sources.reduce((a, x) => a + x.amount, 0), f.uses.reduce((a, x) => a + x.amount, 0), 1);
  // node heights: the larger side (the hub) is `fit` dp; label slots (≥ `slot`) and gaps add to the plot height
  const scale = fit / total;
  const place = (ns: FlowNode[]): Placed[] => {
    let y = top;
    let band = 0;
    return ns.map((n) => {
      const h = Math.max(1, n.amount * scale);
      const slotH = Math.max(slot, h);
      const p: Placed = { ...n, h, slotY: y, slotH, y: y + (slotH - h) / 2, bandY: band };
      y += slotH + gap;
      band += h;
      return p;
    });
  };
  const sources = place(f.sources);
  const uses = place(f.uses);
  const end = (ps: Placed[]) => (ps.length ? ps[ps.length - 1].slotY + ps[ps.length - 1].slotH : top);
  const height = Math.max(end(sources), end(uses)) + 2;
  const hubH = Math.max(sources.reduce((a, x) => a + x.h, 0), uses.reduce((a, x) => a + x.h, 0));
  const hubY = Math.max(top, (height - hubH) / 2);
  // bands enter / leave the hub stacked from its top; a shorter side is centred on it
  const align = (ps: Placed[]) => {
    const sum = ps.reduce((a, x) => a + x.h, 0);
    const off = hubY + (hubH - sum) / 2;
    for (const p of ps) p.bandY += off;
  };
  align(sources);
  align(uses);
  return { height, hubY, hubH, sources, uses, scale };
}

/** Ribbon between two vertical segments (x0, y0..y0+h0) → (x1, y1..y1+h1), cubic with control points at mid-x. */
export function ribbon(x0: number, y0: number, h0: number, x1: number, y1: number, h1: number): string {
  const m = (x0 + x1) / 2;
  const f = (n: number) => n.toFixed(2);
  return `M${f(x0)},${f(y0)}C${f(m)},${f(y0)} ${f(m)},${f(y1)} ${f(x1)},${f(y1)}L${f(x1)},${f(y1 + h1)}C${f(m)},${f(y1 + h1)} ${f(m)},${f(y0 + h0)} ${f(x0)},${f(y0 + h0)}Z`;
}
