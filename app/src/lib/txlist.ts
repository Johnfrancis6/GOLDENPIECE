/**
 * A2 transactions list on the local cache (pure, tested): filters → SQL,
 * period ranges in the user's time zone, and the flat FlashList items with
 * one sticky day header per local day.
 */
import type { Bind } from './db/types';
import type { TxRow } from './sync';
import { fold } from './countries';
import { zoned } from './format';
import { getUserCats } from './categories';
import categories from '../data/categories.json';

export type Direction = 'all' | 'in' | 'out';
export type Period = 'all' | '7d' | '30d' | '3m' | '12m';
export type AmountBand = 'all' | 'lt10k' | '10k_100k' | 'gt100k';

export type TxFilters = {
  accountId?: string | null;
  q?: string;
  /** Top-level category ids; '__none' = uncategorised. A parent matches its children. */
  categories?: string[];
  direction?: Direction;
  period?: Period;
  amount?: AmountBand;
};

export const PAGE = 50;
export const NONE = '__none';

/** Amount bands on the reference-currency amount (XOF: minor = major). */
export const AMOUNT_BANDS: Record<Exclude<AmountBand, 'all'>, [number | null, number | null]> = {
  lt10k: [null, 10_000],
  '10k_100k': [10_000, 100_000],
  gt100k: [100_000, null],
};

const DAY = 86_400_000;
/** Start instant of a period, counted in whole local days (today included). */
export function periodStart(p: Period, now: Date, tz: string): Date | null {
  if (p === 'all') return null;
  const z = zoned(now, tz);
  const midnightUtc = Date.UTC(z.y, z.mo - 1, z.d);
  // offset of the zone at `now` (minutes): local wall clock − UTC
  const offset = Date.UTC(z.y, z.mo - 1, z.d, z.h, z.mi) - Math.floor(now.getTime() / 60_000) * 60_000;
  const localMidnight = midnightUtc - offset;
  if (p === '7d') return new Date(localMidnight - 6 * DAY);
  if (p === '30d') return new Date(localMidnight - 29 * DAY);
  const months = p === '3m' ? 3 : 12;
  const d = new Date(Date.UTC(z.y, z.mo - 1 - months, z.d) - offset);
  return d;
}

/** This local month as [from, to) ISO instants (B22 "ce mois"). */
export function monthRange(now: Date, tz: string): [string, string] {
  const z = zoned(now, tz);
  const offset = Date.UTC(z.y, z.mo - 1, z.d, z.h, z.mi) - Math.floor(now.getTime() / 60_000) * 60_000;
  return [new Date(Date.UTC(z.y, z.mo - 1, 1) - offset).toISOString(), new Date(Date.UTC(z.y, z.mo, 1) - offset).toISOString()];
}

/** Category id and all its descendants (bundled tree + the user's categories, B7.2). */
export function withChildren(ids: string[]): string[] {
  const all = [...(categories as { id: string; parent: string | null }[]),
    ...getUserCats().filter((u) => !u.hidden).map((u) => ({ id: u.id, parent: u.parent_id }))];
  const out = new Set<string>();
  const add = (id: string, depth: number) => {
    out.add(id);
    if (depth < 3) for (const c of all) if (c.parent === id && !out.has(c.id)) add(c.id, depth + 1);
  };
  for (const id of ids) add(id, 0);
  return [...out];
}

export function activeFilterCount(f: TxFilters): number {
  return (f.categories?.length ? 1 : 0) + (f.direction && f.direction !== 'all' ? 1 : 0)
    + (f.period && f.period !== 'all' ? 1 : 0) + (f.amount && f.amount !== 'all' ? 1 : 0);
}

/** SQL over the local `transactions` table (indexes tx_account / tx_booking / tx_category). */
export function buildTxQuery(f: TxFilters, now: Date, tz: string, limit = PAGE, offset = 0): { sql: string; params: Bind[] } {
  const where: string[] = ["status <> 'RJCT'"];
  const params: Bind[] = [];
  if (f.accountId) { where.push('account_id = ?'); params.push(f.accountId); }
  if (f.direction === 'in') where.push("cdt_dbt_ind = 'CRDT'");
  if (f.direction === 'out') where.push("cdt_dbt_ind = 'DBIT'");
  const from = periodStart(f.period ?? 'all', now, tz);
  if (from) { where.push('booking_ts >= ?'); params.push(from.toISOString()); }
  if (f.amount && f.amount !== 'all') {
    const [lo, hi] = AMOUNT_BANDS[f.amount];
    // reference-currency amount (F CFA for the personas), the row amount when not converted yet
    if (lo !== null) { where.push('abs(coalesce(amount_ref, amount_minor)) >= ?'); params.push(lo); }
    if (hi !== null) { where.push('abs(coalesce(amount_ref, amount_minor)) < ?'); params.push(hi); }
  }
  if (f.categories?.length) {
    const none = f.categories.includes(NONE);
    const ids = withChildren(f.categories.filter((c) => c !== NONE));
    const parts: string[] = [];
    if (ids.length) { parts.push(`category_id in (${ids.map(() => '?').join(', ')})`); params.push(...ids); }
    if (none) parts.push('category_id is null');
    where.push(`(${parts.join(' or ')})`);
  }
  const pat = likePattern(f.q);
  if (pat) {
    where.push("(coalesce(cp_name, '') like ? or coalesce(label, '') like ?)");
    params.push(pat, pat);
  }
  params.push(limit, offset);
  return { sql: `select * from transactions where ${where.join(' and ')} order by booking_ts desc, id desc limit ? offset ?`, params };
}

/**
 * SQLite has no unaccent and LIKE folds ASCII case only: letters that may
 * carry an accent (and separators) become `_`, so the pattern is a superset;
 * `matchesQuery` then keeps the exact accent-insensitive matches.
 */
export function likePattern(q: string | undefined): string | null {
  const f = fold(q?.trim() ?? '');
  if (!f) return null;
  return `%${f.replace(/[^a-z0-9]|[aeiouycn]/g, '_')}%`;
}

export function matchesQuery(r: Pick<TxRow, 'cp_name' | 'label'>, q: string | undefined): boolean {
  const f = fold(q?.trim() ?? '');
  if (!f) return true;
  return fold(r.cp_name ?? '').includes(f) || fold(r.label ?? '').includes(f);
}

// ── sticky day headers ──────────────────────────────────────────────────────
export type DayHeader = { type: 'day'; key: string; y: number; mo: number; d: number; inMinor: number; outMinor: number; currency: string | null };
export type Item = DayHeader | { type: 'tx'; key: string; row: TxRow };

/** Flat list for FlashList: a header before each local day + its index for stickyHeaderIndices. */
export function dayItems(rows: TxRow[], tz: string): { items: Item[]; headers: number[] } {
  const items: Item[] = [];
  const headers: number[] = [];
  let cur: DayHeader | null = null;
  for (const r of rows) {
    const z = zoned(new Date(r.booking_ts), tz);
    const key = `${z.y}-${z.mo}-${z.d}`;
    if (!cur || cur.key !== `d:${key}`) {
      cur = { type: 'day', key: `d:${key}`, y: z.y, mo: z.mo, d: z.d, inMinor: 0, outMinor: 0, currency: r.currency };
      headers.push(items.length);
      items.push(cur);
    }
    if (cur.currency !== r.currency) cur.currency = null; // mixed currencies: no day total
    if (r.cdt_dbt_ind === 'CRDT') cur.inMinor += r.amount_minor; else cur.outMinor += r.amount_minor;
    items.push({ type: 'tx', key: r.id, row: r });
  }
  return { items, headers };
}

const WD_FR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MO_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Sticky header text: 'today' / 'yesterday' (caller translates) or "lun. 24 nov." / "Mon, Nov 24" (+ year when not this year). */
export function dayLabel(h: Pick<DayHeader, 'y' | 'mo' | 'd'>, now: Date, tz: string, lang: 'fr' | 'en'): 'today' | 'yesterday' | string {
  const z = zoned(now, tz);
  const diff = (Date.UTC(z.y, z.mo - 1, z.d) - Date.UTC(h.y, h.mo - 1, h.d)) / DAY;
  if (diff === 0) return 'today';
  if (diff === 1) return 'yesterday';
  const wd = new Date(Date.UTC(h.y, h.mo - 1, h.d)).getUTCDay();
  const year = h.y !== z.y ? ` ${h.y}` : '';
  return lang === 'fr' ? `${WD_FR[wd]} ${h.d} ${MO_FR[h.mo - 1]}${year}` : `${WD_EN[wd]}, ${MO_EN[h.mo - 1]} ${h.d}${year ? ',' + year : ''}`;
}
