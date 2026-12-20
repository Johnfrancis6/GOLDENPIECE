/**
 * P6 asset detail (B8.2): pure helpers on the `api.get_asset` payload
 * (API.md §2.4) — candles per range (G6 §1: 3M daily, 1A weekly, 5A monthly),
 * G1 monotone line path, G0 value / time labels, G6 candle geometry, B8
 * summary numbers, "Ma position" figures. Tested in asset.test.ts.
 */
import { formatDate, type Lang } from './format';

export type Range = '3M' | '1Y' | '5Y';
export const RANGES: readonly Range[] = ['3M', '1Y', '5Y'];
/** [date, open, high, low, close] */
export type Candle = [string, number, number, number, number];
export type AssetStats = {
  last: number | null; as_of: string | null; freshness: 'delayed' | 'daily' | 'monthly' | 'manual' | 'peg';
  change_1d: number | null; change_1y: number | null; vol_ann: number | null; beta: number | null; benchmark: string | null;
};
export type MyPosition = {
  qty: number; currency: string; cost_minor: number; avg_cost_minor: number | null; realised_minor: number; value_minor?: number;
};
export type Asset = {
  instrument: { id: string; name: string; class: string; currency: string; unit: string | null; proxy_of: string | null; group: string | null };
  range: Range; interval: 'day' | 'month';
  candles: Candle[]; stats: AssetStats; my_position: MyPosition | null;
  attribution_text_key: string | null; history_attribution_text_key: string | null;
};

/** Monday (UTC) of an ISO date's week. */
export function weekOf(d: string): string {
  const t = new Date(d + 'T00:00:00Z');
  const dow = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - dow);
  return t.toISOString().slice(0, 10);
}

/** Daily candles → weekly (G6 §1: 1A = ~52 candles). Open = first open, close = last close. */
export function toWeekly(c: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const x of c) {
    const w = weekOf(x[0]);
    const last = out[out.length - 1];
    if (last && last[0] === w) {
      last[2] = Math.max(last[2], x[2]); last[3] = Math.min(last[3], x[3]); last[4] = x[4];
    } else out.push([w, x[1], x[2], x[3], x[4]]);
  }
  return out;
}

/** Candles drawn for a range: the API gives daily 3M / 1Y and monthly 5Y; 1A is grouped by week. */
export function candlesFor(a: Asset, mode: 'line' | 'candles'): Candle[] {
  if (mode === 'candles' && a.range === '1Y' && a.interval === 'day') return toWeekly(a.candles);
  return a.candles;
}

/** Monthly series (agri) are always a line: the Courbe · Bougies switch is hidden (G6 §1). */
export function canShowCandles(a: Asset): boolean {
  return a.stats.freshness !== 'monthly' && a.instrument.class !== 'index';
}

// ── geometry ────────────────────────────────────────────────────────────────
export type Box = { w: number; h: number; top: number; bottom: number };
export type Scale = { min: number; max: number; y: (v: number) => number };

/** Y scale over the drawn values with 8 % headroom each side (no grid, G0). */
export function yScale(values: number[], box: Box): Scale {
  let min = Math.min(...values), max = Math.max(...values);
  if (!Number.isFinite(min)) { min = 0; max = 1; }
  if (max === min) { max += Math.abs(max) * 0.01 || 1; min -= Math.abs(min) * 0.01 || 1; }
  const pad = (max - min) * 0.08;
  const lo = min - pad, hi = max + pad;
  const span = box.h - box.top - box.bottom;
  return { min: lo, max: hi, y: (v) => box.top + (1 - (v - lo) / (hi - lo)) * span };
}

/** x of point i of n over the plot width (points centred in their slot for candles). */
export function xAt(i: number, n: number, w: number, slots = false): number {
  if (slots) return ((i + 0.5) / n) * w;
  return n <= 1 ? w / 2 : (i / (n - 1)) * w;
}

/** Monotone cubic (Fritsch–Carlson) through the points: never overshoots the data (G1 §2). */
export function monotonePath(pts: [number, number][]): string {
  const n = pts.length;
  if (n === 0) return '';
  const f = (v: number) => v.toFixed(1);
  if (n === 1) return `M${f(pts[0][0])},${f(pts[0][1])}`;
  const dx: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    m.push(dx[i] === 0 ? 0 : (pts[i + 1][1] - pts[i][1]) / dx[i]);
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${f(pts[i][0] + h)},${f(pts[i][1] + t[i] * h)} ${f(pts[i + 1][0] - h)},${f(pts[i + 1][1] - t[i + 1] * h)} ${f(pts[i + 1][0])},${f(pts[i + 1][1])}`;
  }
  return d;
}

export type CandleGeom = { x: number; bodyX: number; bodyW: number; top: number; height: number; wickTop: number; wickBottom: number; up: boolean };

/** G6 §2: slot = width / n, body 60 % (min 2 dp), body height ≥ 1 dp, wick from high to low. */
export function candleGeom(c: Candle[], w: number, s: Scale): CandleGeom[] {
  const slot = w / Math.max(c.length, 1);
  const bodyW = Math.max(2, slot * 0.6);
  return c.map(([, o, h, l, cl], i) => {
    const x = (i + 0.5) * slot;
    const yo = s.y(o), yc = s.y(cl);
    const top = Math.min(yo, yc);
    return { x, bodyX: x - bodyW / 2, bodyW, top, height: Math.max(1, Math.abs(yo - yc)), wickTop: s.y(h), wickBottom: s.y(l), up: cl >= o };
  });
}

/** 3 value labels (top, middle, bottom of the data range), G0. */
export function valueTicks(values: number[]): number[] {
  const min = Math.min(...values), max = Math.max(...values);
  return [max, (max + min) / 2, min];
}

/** ≤ 4 time labels under the plot: indexes spread over the series (first, thirds, last). */
export function timeTicks(n: number, max = 4): number[] {
  if (n <= 0) return [];
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: max }, (_, i) => Math.round((i * (n - 1)) / (max - 1)));
}

const MONTHS_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Time label: "9 nov." for 3M, "janv." for 1A, "2024" for 5A (January) else "juil." */
export function timeLabel(d: string, range: Range, lang: Lang): string {
  const [y, m, day] = d.split('-').map(Number);
  const mon = (lang === 'fr' ? MONTHS_FR : MONTHS_EN)[m - 1];
  if (range === '3M') return lang === 'fr' ? `${day} ${mon}` : `${mon} ${day}`;
  if (range === '5Y') return String(y);
  return m === 1 ? String(y) : mon;
}

const DAYS_FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LONG_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const LONG_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Scrub date line (B8 §3): "mardi 12 août 2026"; weekly "semaine du 3 nov. 2026"; monthly "novembre 2026". */
export function scrubDate(d: string, interval: 'day' | 'week' | 'month', lang: Lang): string {
  const t = new Date(d + 'T12:00:00Z');
  const y = t.getUTCFullYear(), m = t.getUTCMonth(), day = t.getUTCDate();
  if (interval === 'month') return lang === 'fr' ? `${LONG_FR[m]} ${y}` : `${LONG_EN[m]} ${y}`;
  if (interval === 'week') return lang === 'fr' ? `semaine du ${formatDate(t, 'UTC', lang, true)}` : `week of ${formatDate(t, 'UTC', lang, true)}`;
  return lang === 'fr' ? `${DAYS_FR[t.getUTCDay()]} ${day} ${LONG_FR[m]} ${y}` : `${DAYS_EN[t.getUTCDay()]}, ${LONG_EN[m]} ${day}, ${y}`;
}

// ── numbers ─────────────────────────────────────────────────────────────────
/** Change over the shown range: last close vs first close (B8 summary, G1 line). */
export function rangeChange(c: Candle[]): { pct: number; first: number; last: number } | null {
  if (c.length < 2 || !(c[0][4] > 0)) return null;
  const first = c[0][4], last = c[c.length - 1][4];
  return { pct: (last / first - 1) * 100, first, last };
}

export type PositionView = {
  qty: number; currency: string; value: number | null; avgCost: number | null;
  unrealised: number | null; unrealisedPct: number | null; realised: number;
};

/** "Ma position" (S4 P6): value, quantity, average cost, unrealised gain (value − cost); realised only when ≠ 0. */
export function positionView(p: MyPosition | null): PositionView | null {
  if (!p || (p.qty <= 0 && !p.realised_minor)) return null;
  const value = p.value_minor ?? null;
  const unrealised = value !== null && p.qty > 0 ? value - p.cost_minor : null;
  return {
    qty: p.qty, currency: p.currency, value, avgCost: p.avg_cost_minor,
    unrealised, unrealisedPct: unrealised !== null && p.cost_minor > 0 ? (unrealised / p.cost_minor) * 100 : null,
    realised: p.realised_minor,
  };
}

/** Annualised volatility 0.1506 → 15,1 %. */
export function pctText(v: number, lang: Lang, dec = 1): string {
  const s = v.toFixed(dec);
  return lang === 'fr' ? `${s.replace('.', ',')} %` : `${s}%`;
}
export function betaText(v: number, lang: Lang): string {
  const s = v.toFixed(2);
  return lang === 'fr' ? s.replace('.', ',') : s;
}
