/**
 * Dev fixtures for the gallery and the scroll test (B7.1): the bundled tour
 * Home plus a euro account, and N deterministic fictitious operations
 * spread over the accounts (seeded, so screenshots and timings repeat).
 */
import tour from '../data/tour.json';
import type { Home } from '../lib/api';
import type { TxRow } from '../lib/sync';

export function fixtureHome(withEuro = true): Home {
  const h = JSON.parse(JSON.stringify(tour.home)) as Home;
  if (withEuro) {
    h.accounts.push({ id: 'fx-eur-1', kind: 'bank', display_name: 'Compte en euros', institution: 'bank_demo',
      balance: { m: 184_250, c: 'EUR' }, balance_ref: Math.round(1842.5 * 655.957), currency: 'EUR' });
  }
  return h;
}

const PAYEES: [string, string | null, 'CRDT' | 'DBIT', number, number][] = [
  // name, category, direction, min, max (F CFA)
  ['Marché Sandaga', 'groceries.market', 'DBIT', 1_500, 18_000],
  ['Supermarché Mermoz', 'groceries.supermarket', 'DBIT', 4_000, 65_000],
  ['Boutique Chez Fatou', 'groceries.shop', 'DBIT', 500, 6_000],
  ['Taxi moto', 'transport.taxi', 'DBIT', 1_000, 5_000],
  ['Station Liberté 6', 'transport.fuel', 'DBIT', 10_000, 40_000],
  ['Facture électricité', 'bills.electricity', 'DBIT', 12_000, 45_000],
  ['Facture eau', 'bills.water', 'DBIT', 5_000, 15_000],
  ['Restaurant Le Lagon', 'restaurant.eating_out', 'DBIT', 6_000, 30_000],
  ['Pharmacie du Plateau', 'health.pharmacy', 'DBIT', 2_000, 25_000],
  ['Transfert Awa Ndiaye', null, 'DBIT', 5_000, 50_000],
  ['Dépôt agent Kola', null, 'CRDT', 10_000, 100_000],
  ['Salaire Société Baobab', 'income.salary', 'CRDT', 650_000, 650_000],
  ['Retrait DAB', null, 'DBIT', 10_000, 100_000],
];

/** Mulberry32: tiny seeded PRNG. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `n` operations, newest first, about 6 per day back from `now`. */
export function fixtureTransactions(n: number, accountIds: string[], now = Date.UTC(2026, 10, 30, 17, 0), seed = 7): TxRow[] {
  const r = rng(seed);
  const out: TxRow[] = [];
  let t = now;
  for (let i = 0; i < n; i++) {
    t -= Math.floor(r() * 4 * 3600_000) + 600_000;
    const [name, cat, dir, lo, hi] = PAYEES[Math.floor(r() * PAYEES.length)];
    const amount = Math.round((lo + r() * (hi - lo)) / 50) * 50;
    const iso = new Date(t).toISOString();
    out.push({
      id: `fx-${String(i).padStart(5, '0')}`, account_id: accountIds[i % accountIds.length], booking_ts: iso,
      status: i < 2 ? 'PDNG' : 'BOOK', cdt_dbt_ind: dir, amount_minor: amount, currency: 'XOF', amount_ref: amount,
      label: name.toUpperCase(), cp_name: name, category_id: cat, category_source: cat ? 'rule' : 'none',
      op_type: null, alert_id: i === 5 ? 'fx-alert' : null, row_version: 1, updated_at: iso,
    });
  }
  return out;
}
