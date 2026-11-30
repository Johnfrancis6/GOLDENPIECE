import { memoryDb } from './nodeDb';
import { migrate } from '../src/lib/db/schema';
import { SyncEngine, type TxRow } from '../src/lib/sync';
import { activeFilterCount, dayItems, dayLabel, likePattern, matchesQuery, periodStart, withChildren } from '../src/lib/txlist';

const TZ = 'Africa/Abidjan'; // UTC+0
const NOW = new Date('2026-11-30T12:00:00Z');

let n = 0;
function row(p: Partial<TxRow>): TxRow {
  n++;
  const r: TxRow = {
    id: `t${String(n).padStart(4, '0')}`, account_id: 'a1', booking_ts: '2026-11-30T09:00:00Z', status: 'BOOK', cdt_dbt_ind: 'DBIT',
    amount_minor: 5000, currency: 'XOF', amount_ref: 5000, label: null, cp_name: 'Shop', category_id: null, category_source: 'none',
    op_type: null, alert_id: null, row_version: 1, updated_at: '2026-11-30T09:00:00Z', ...p,
  };
  if (p.amount_ref === undefined) r.amount_ref = r.amount_minor;
  return r;
}

async function engineWith(rows: TxRow[]) {
  const db = memoryDb();
  await migrate(db);
  for (const r of rows) {
    await db.runAsync(
      `insert into transactions (id, account_id, booking_ts, status, cdt_dbt_ind, amount_minor, currency, amount_ref, label, cp_name,
        category_id, category_source, op_type, alert_id, row_version, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      r.id, r.account_id, r.booking_ts, r.status, r.cdt_dbt_ind, r.amount_minor, r.currency, r.amount_ref, r.label, r.cp_name,
      r.category_id, r.category_source, r.op_type, r.alert_id, r.row_version, r.updated_at);
  }
  return new SyncEngine(db, async () => ({}) as never);
}

describe('periods', () => {
  it('counts whole local days, today included', () => {
    expect(periodStart('7d', NOW, TZ)?.toISOString()).toBe('2026-11-24T00:00:00.000Z');
    expect(periodStart('30d', NOW, TZ)?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(periodStart('3m', NOW, TZ)?.toISOString()).toBe('2026-08-30T00:00:00.000Z');
    expect(periodStart('all', NOW, TZ)).toBeNull();
  });
  it('uses the zone offset (Paris, UTC+1 in winter)', () => {
    expect(periodStart('7d', NOW, 'Europe/Paris')?.toISOString()).toBe('2026-11-23T23:00:00.000Z');
  });
});

describe('filters on the local cache', () => {
  const rows = [
    row({ cp_name: 'Marché Sandaga', category_id: 'groceries.market', amount_minor: 12_000 }),
    row({ cp_name: 'SENELEC', category_id: 'housing.utilities', amount_minor: 45_000, booking_ts: '2026-11-20T09:00:00Z' }),
    row({ cp_name: 'Salaire', cdt_dbt_ind: 'CRDT', amount_minor: 650_000, booking_ts: '2026-10-01T09:00:00Z' }),
    row({ cp_name: 'Taxi', category_id: 'transport.taxi', amount_minor: 2_000, account_id: 'a2' }),
    row({ cp_name: 'Refusé', status: 'RJCT' }),
  ];

  it('account, direction, amount, period, category (parent matches children), uncategorised', async () => {
    const e = await engineWith(rows);
    const ids = async (f: Parameters<SyncEngine['queryTransactions']>[0]) => (await e.queryTransactions(f, NOW, TZ)).rows.map((r) => r.cp_name);
    // same booking time: newest id first
    expect(await ids({})).toEqual(['Taxi', 'Marché Sandaga', 'SENELEC', 'Salaire']);
    expect(await ids({ accountId: 'a2' })).toEqual(['Taxi']);
    expect(await ids({ direction: 'in' })).toEqual(['Salaire']);
    expect(await ids({ direction: 'out', amount: '10k_100k' })).toEqual(['Marché Sandaga', 'SENELEC']);
    expect(await ids({ amount: 'lt10k' })).toEqual(['Taxi']);
    expect(await ids({ amount: 'gt100k' })).toEqual(['Salaire']);
    expect(await ids({ period: '7d' })).toEqual(['Taxi', 'Marché Sandaga']);
    expect(await ids({ categories: ['groceries'] })).toEqual(['Marché Sandaga']);
    expect(await ids({ categories: ['__none', 'transport'] })).toEqual(['Taxi', 'Salaire']);
  });

  it('search ignores accents and case, both ways', async () => {
    const e = await engineWith(rows);
    const q = async (s: string) => (await e.queryTransactions({ q: s }, NOW, TZ)).rows.map((r) => r.cp_name);
    expect(await q('marche')).toEqual(['Marché Sandaga']);
    expect(await q('MARCHÉ')).toEqual(['Marché Sandaga']);
    expect(await q('senelec')).toEqual(['SENELEC']);
    expect(await q('zzz')).toEqual([]);
    expect(likePattern('Marché')).toBe('%m_r_h_%');
    expect(matchesQuery({ cp_name: null, label: 'Ogooué Money' }, 'ogooue')).toBe(true);
  });

  it('pages of 50 over 1,000 rows, no row lost or repeated', async () => {
    const many = Array.from({ length: 1000 }, (_, i) => row({ booking_ts: new Date(NOW.getTime() - i * 3_600_000).toISOString(), cp_name: `Shop ${i}` }));
    const e = await engineWith(many);
    const seen = new Set<string>();
    let off = 0, pages = 0;
    for (;;) {
      const p = await e.queryTransactions({}, NOW, TZ, off);
      p.rows.forEach((r) => seen.add(r.id));
      pages++;
      off = p.next;
      if (p.end) break;
    }
    expect(seen.size).toBe(1000);
    expect(pages).toBe(21); // 20 full pages + the empty end page
  });

  it('counts active filters and expands categories', () => {
    expect(activeFilterCount({ q: 'x', direction: 'all' })).toBe(0);
    expect(activeFilterCount({ direction: 'in', period: '7d', categories: ['groceries'], amount: 'lt10k' })).toBe(4);
    expect(withChildren(['transport'])).toEqual(expect.arrayContaining(['transport', 'transport.taxi', 'transport.public']));
  });
});

describe('sticky day headers', () => {
  it('one header per local day, with day in/out totals', () => {
    const rows = [
      row({ booking_ts: '2026-11-30T23:30:00Z', amount_minor: 1000 }),
      row({ booking_ts: '2026-11-30T08:00:00Z', amount_minor: 500, cdt_dbt_ind: 'CRDT' }),
      row({ booking_ts: '2026-11-29T10:00:00Z', amount_minor: 200 }),
    ];
    const { items, headers } = dayItems(rows, TZ);
    expect(headers).toEqual([0, 3]);
    expect(items[0]).toMatchObject({ type: 'day', d: 30, inMinor: 500, outMinor: 1000, currency: 'XOF' });
    // Paris: 23:30 UTC on the 30th is already 1 December
    expect(dayItems(rows, 'Europe/Paris').headers).toEqual([0, 2, 4]);
  });
  it('mixed currencies on one day: no day total', () => {
    const { items } = dayItems([row({ currency: 'EUR' }), row({})], TZ);
    expect(items[0]).toMatchObject({ type: 'day', currency: null });
  });
});

describe('day labels', () => {
  it('today, yesterday, weekday + date, year when not this year', () => {
    expect(dayLabel({ y: 2026, mo: 11, d: 30 }, NOW, TZ, 'fr')).toBe('today');
    expect(dayLabel({ y: 2026, mo: 11, d: 29 }, NOW, TZ, 'fr')).toBe('yesterday');
    expect(dayLabel({ y: 2026, mo: 11, d: 24 }, NOW, TZ, 'fr')).toBe('mar. 24 nov.');
    expect(dayLabel({ y: 2026, mo: 11, d: 24 }, NOW, TZ, 'en')).toBe('Tue, Nov 24');
    expect(dayLabel({ y: 2025, mo: 12, d: 31 }, NOW, TZ, 'fr')).toBe('mer. 31 déc. 2025');
  });
});
