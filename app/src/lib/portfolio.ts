/**
 * P1 Portefeuille (B8.1): `api.get_portfolio` payload (API.md §2.4, migration
 * 20261204000100) → hero, G4 / B11 allocation, B10 groups. Pure, tested.
 */
import { formatDate, type Lang } from './format';

export type Money = { m: number; c: string; r?: number };
export type Position = {
  instrument_id: string; name: string; class: string; currency: string; qty: number;
  avg_cost: Money; last_price: number | null; price_as_of: string | null;
  freshness: 'delayed' | 'monthly' | 'manual' | 'daily' | 'peg'; value: Money; value_ref: number;
  unrealised: Money; unrealised_pct: number | null; realised: Money; proxy_of: string | null;
};
export type RealEstate = {
  id: string; name: string; country: string | null; currency: string; value?: Money | null; value_ref: number | null; valued_on: string | null; stale: boolean; row_version: number;
};
export type Debt = {
  id: string; name: string; lender: string | null; currency: string; balance_ref: number; rate_bp: number | null;
  monthly_payment: { m: number; c: string } | null; row_version: number;
  balance?: Money; principal?: Money; start_date?: string | null; end_date?: string | null;
};
export type AllocItem = { key: string; value_ref: number; share: number };
export type Grouping = 'class' | 'currency' | 'country';
export type Portfolio = {
  ref_currency: string;
  change_month: { abs: number; pct: number; from: string; to: string } | null;
  series_as_of: string | null;
  positions: Position[];
  real_estate: RealEstate[];
  debts: Debt[];
  allocation: Record<Grouping, AllocItem[]>;
  totals: { positions_ref: number; real_estate_ref: number; debts_ref: number; investments_ref: number };
};

/** P1 hero: what the user owns in Placements minus debts (S4 §2, "Valeur nette"). */
export function netValue(p: Portfolio): number {
  return p.totals.investments_ref - p.totals.debts_ref;
}

/** Positions still held (a fully sold line only carries a realised gain → P6). */
export function heldPositions(p: Portfolio): Position[] {
  return p.positions.filter((x) => x.qty > 0).sort((a, b) => b.value_ref - a.value_ref);
}

export function isEmpty(p: Portfolio): boolean {
  return heldPositions(p).length === 0 && p.real_estate.length === 0 && p.debts.length === 0;
}

/** Newest delayed price time (hero freshness), else the batch day. */
export function pricesAsOf(p: Portfolio): string | null {
  const ts = heldPositions(p).filter((x) => x.freshness === 'delayed' && x.price_as_of).map((x) => x.price_as_of as string).sort();
  return ts.length ? ts[ts.length - 1] : p.series_as_of;
}

// ── G4 slices ───────────────────────────────────────────────────────────────
/** API class → G4 class key (F1 §5 fixed colours). index proxies and ETFs are "Fonds"; fx / commodities share slot 6. */
export type ClassKey = 'stocks' | 'funds' | 'bonds' | 'realEstate' | 'crypto' | 'commoditiesCash';
export function classKey(apiClass: string): ClassKey {
  switch (apiClass) {
    case 'equity': return 'stocks';
    case 'etf': case 'index_proxy': return 'funds';
    case 'bond': return 'bonds';
    case 'real_estate': return 'realEstate';
    case 'crypto': return 'crypto';
    default: return 'commoditiesCash';
  }
}
const CLASS_SLOT: Record<ClassKey, number> = { stocks: 0, funds: 1, bonds: 2, realEstate: 3, crypto: 4, commoditiesCash: 5 };

export type Slice = { key: string; value_ref: number; share: number; slot: number | 'other'; keys?: AllocItem[] };

// currency / country keys keep the slot they got at first display for the session (G4 §2)
const sessionSlots: Record<'currency' | 'country', Map<string, number>> = { currency: new Map(), country: new Map() };
export function resetSlots() { sessionSlots.currency.clear(); sessionSlots.country.clear(); }

export const MAX_SLICES = 6;

/** Merge class keys that share a G4 slot (etf + index_proxy), top 6 by share + "Autres", slots fixed. */
export function slices(p: Portfolio, g: Grouping): Slice[] {
  let items = [...(p.allocation[g] ?? [])].filter((x) => x.value_ref > 0);
  if (g === 'class') {
    const m = new Map<string, AllocItem>();
    for (const x of items) {
      const k = classKey(x.key);
      const o = m.get(k);
      m.set(k, o ? { key: k, value_ref: o.value_ref + x.value_ref, share: o.share + x.share } : { key: k, value_ref: x.value_ref, share: x.share });
    }
    items = [...m.values()];
  }
  items.sort((a, b) => b.value_ref - a.value_ref || a.key.localeCompare(b.key));
  const head = items.length > MAX_SLICES + 1 ? items.slice(0, MAX_SLICES) : items;
  const rest = items.length > MAX_SLICES + 1 ? items.slice(MAX_SLICES) : [];
  const out: Slice[] = head.map((x) => ({ ...x, slot: 0 }));
  if (g === 'class') {
    for (const s of out) s.slot = CLASS_SLOT[s.key as ClassKey] ?? 5;
  } else {
    const mem = sessionSlots[g];
    const used = new Set<number>();
    for (const s of out) { const k = mem.get(s.key); if (k !== undefined && !used.has(k)) { s.slot = k; used.add(k); } else s.slot = -1; }
    for (const s of out) {
      if (s.slot !== -1) continue;
      let k = 0;
      while (used.has(k)) k++;
      s.slot = k; used.add(k); mem.set(s.key, k);
    }
  }
  if (rest.length) {
    out.push({ key: 'other', slot: 'other', keys: rest,
      value_ref: rest.reduce((a, x) => a + x.value_ref, 0), share: rest.reduce((a, x) => a + x.share, 0) });
  }
  return out;
}

export const DONUT = { size: 200, outer: 92, stroke: 16, gap: 2, minDeg: 1.5 };

/** Arc angles (degrees from 12 o'clock, clockwise) with a 2 dp gap on the mid radius; thin slices ≥ 1.5°. */
export function arcs(shares: number[], o = DONUT): { start: number; end: number }[] {
  const n = shares.length;
  if (!n) return [];
  if (n === 1) return [{ start: 0, end: 360 }];
  const mid = o.outer - o.stroke / 2;
  const gapDeg = (o.gap / (2 * Math.PI * mid)) * 360;
  const avail = 360 - n * gapDeg;
  const total = shares.reduce((a, b) => a + b, 0) || 1;
  let sweeps = shares.map((s) => (s / total) * avail);
  // lift thin slices to the minimum, taking the difference from the others in proportion
  const thin = sweeps.map((s) => s < o.minDeg);
  const lift = sweeps.reduce((a, s, i) => a + (thin[i] ? o.minDeg - s : 0), 0);
  const big = sweeps.reduce((a, s, i) => a + (thin[i] ? 0 : s), 0);
  sweeps = sweeps.map((s, i) => (thin[i] ? o.minDeg : s - (lift * s) / big));
  const out: { start: number; end: number }[] = [];
  let a = gapDeg / 2;
  for (const s of sweeps) { out.push({ start: a, end: a + s }); a += s + gapDeg; }
  return out;
}

/** SVG path of a ring arc (stroke drawn on the mid radius). */
export function arcPath(start: number, end: number, o = DONUT): string {
  const c = o.size / 2;
  const r = o.outer - o.stroke / 2;
  const pt = (deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return `${(c + r * Math.cos(rad)).toFixed(2)} ${(c + r * Math.sin(rad)).toFixed(2)}`;
  };
  if (end - start >= 359.99) return `M ${pt(0)} A ${r} ${r} 0 1 1 ${pt(180)} A ${r} ${r} 0 1 1 ${pt(359.999)}`;
  return `M ${pt(start)} A ${r} ${r} 0 ${end - start > 180 ? 1 : 0} 1 ${pt(end)}`;
}

/** Hit test on the ring (radius 76-100 dp): index of the slice touched, or null. */
export function hitSlice(x: number, y: number, a: { start: number; end: number }[], o = DONUT): number | null {
  const c = o.size / 2;
  const dx = x - c, dy = y - c;
  const r = Math.hypot(dx, dy);
  if (r < 76 || r > 100) return null;
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
  if (deg < 0) deg += 360;
  const gap = 1.5; // half a gap either side still selects the nearest slice
  for (let i = 0; i < a.length; i++) if (deg >= a[i].start - gap && deg <= a[i].end + gap) return i;
  return null;
}

// ── B10 rows ────────────────────────────────────────────────────────────────
const METAL_OZ = new Set(['XAU', 'XAG', 'XPT', 'XPD']);

/** Decimals for a quantity: crypto up to 8 significant decimals, others ≤ 4, no trailing zeros. */
export function formatQty(q: number, lang: Lang, maxDec = 4): string {
  const s = q.toFixed(maxDec).replace(/\.?0+$/, '');
  const [i, d] = s.split('.');
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'fr' ? ' ' : ',');
  return d ? `${int}${lang === 'fr' ? ',' : '.'}${d}` : int;
}

/** Quantity with its unit (B10 §4): "120 titres", "14 parts", "0,012 BTC", "2 oz". */
export function qtyText(x: Position, lang: Lang): string {
  const k = classKey(x.class);
  if (k === 'crypto') return `${formatQty(x.qty, lang, 8)} ${x.instrument_id}`;
  if (x.class === 'commodity' && METAL_OZ.has(x.instrument_id)) return `${formatQty(x.qty, lang)} oz`;
  const n = formatQty(x.qty, lang);
  const one = x.qty <= 1;
  if (k === 'stocks') return lang === 'fr' ? `${n} ${one ? 'titre' : 'titres'}` : `${n} ${one ? 'share' : 'shares'}`;
  if (k === 'funds') return lang === 'fr' ? `${n} ${one ? 'part' : 'parts'}` : `${n} ${one ? 'unit' : 'units'}`;
  return lang === 'fr' ? `${n} ${one ? 'unité' : 'unités'}` : `${n} ${one ? 'unit' : 'units'}`;
}

export type SubPart = { kind: 'proxy'; ticker: string } | { kind: 'monthly' } | { kind: 'manual' } | { kind: 'stale'; date: string };

/** Special subtitle part: proxy ticker, monthly / manual price, or the quote date beyond 7 days (B9 rule). */
export function subPart(x: Position, now: number, tz: string, lang: Lang): SubPart | null {
  if (x.freshness === 'manual') return { kind: 'manual' };
  if (x.freshness === 'monthly') return { kind: 'monthly' };
  if (x.price_as_of && now - Date.parse(x.price_as_of) > 7 * 86_400_000) {
    return { kind: 'stale', date: formatDate(new Date(x.price_as_of), tz, lang, true) };
  }
  if (x.proxy_of) return { kind: 'proxy', ticker: x.instrument_id };
  return null;
}

/** Real estate older than 6 months → "À réévaluer" (B10 §4; the server flag uses the same rule). */
export function reStale(r: RealEstate, now: number): boolean {
  if (r.stale) return true;
  if (!r.valued_on) return false;
  const d = new Date(r.valued_on + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + 6);
  return d.getTime() < now;
}

export function realEstateRows(p: Portfolio): RealEstate[] {
  return [...p.real_estate].sort((a, b) => (b.value_ref ?? 0) - (a.value_ref ?? 0));
}
export function debtRows(p: Portfolio): Debt[] {
  return [...p.debts].sort((a, b) => b.balance_ref - a.balance_ref);
}

/** "6,5 %" with one decimal when needed. */
export function rateText(bp: number, lang: Lang): string {
  const v = bp / 100;
  let s = Number.isInteger(v) ? String(v) : v.toFixed(v * 10 === Math.round(v * 10) ? 1 : 2);
  if (lang === 'fr') s = s.replace('.', ',');
  return `${s}${lang === 'fr' ? ' ' : ''}%`;
}

/** Allocation share "86,4 %" (one decimal, B11 §5). */
export function shareText(share: number, lang: Lang): string {
  const s = (Math.round(share * 1000) / 10).toFixed(1);
  return lang === 'fr' ? `${s.replace('.', ',')} %` : `${s}%`;
}
