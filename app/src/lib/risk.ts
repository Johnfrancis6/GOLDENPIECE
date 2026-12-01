/**
 * P8 Risque + P9 Performance (B8.4): payload types (API.md §2.7-§2.8) and the
 * pure helpers the screens use — B7 tile values, B12 neutral scale levels,
 * drawdown summary, concentration texts, G7 rows, custom period checks.
 */
import { formatChangePct, type Lang } from './format';
import { classKey } from './portfolio';

const NNBSP = ' ';
const MINUS = '−';

// ── Risk (API.md §2.7) ─────────────────────────────────────────────────────
export type Metric = 'vol_ann' | 'beta' | 'var95_1d' | 'cvar95_1d' | 'var95_1m' | 'cvar95_1m' | 'max_drawdown';
export type Figure = { metric: Metric; value: number | null; value_ref: number | null; n_obs: number; method_key: string; status: 'ok' | 'insufficient' };
export type ExpItem = { key: string; value_ref: number; share: number };
export type Breach = { key: string; name: string; share: number; value_ref: number };
export type Excluded = { key: string; name: string; value_ref: number | null; reason: 'real_estate' | 'monthly_price' | 'insufficient_history' };
export type Risk = {
  as_of: string | null;
  status: 'ok' | 'pending';
  figures: Figure[];
  var_details?: { var95_1m_hist: number; value_ref: number | null; n_windows: number } | null;
  betas?: { instrument_id: string; beta: number; n_obs: number }[];
  drawdown: [string, number][];
  exposures: { class?: ExpItem[]; currency?: ExpItem[]; country?: ExpItem[]; sector?: ExpItem[] } | null;
  concentration: { threshold_pct: number; breaches: Breach[] };
  excluded: Excluded[];
  minimums: Record<string, number>;
};

export function figure(r: Risk, m: Metric): Figure | null {
  return r.figures.find((f) => f.metric === m) ?? null;
}

/** A figure the screen can show (status ok and a value). */
export function okValue(f: Figure | null): number | null {
  return f && f.status === 'ok' && f.value !== null && Number.isFinite(f.value) ? f.value : null;
}

/** Nothing quoted to measure: no figure ok and no drawdown (only real estate / monthly prices, or nothing). */
export function noQuoted(r: Risk): boolean {
  return !r.figures.some((f) => f.status === 'ok') && r.drawdown.length < 2;
}

/** Days of returns the figure needs (ARCHITECTURE §14 minimums) — for "Il faut {n} jours de cours, vous en avez {m}." */
export function minimumFor(m: Metric, mins: Record<string, number>): number | null {
  const k = m === 'vol_ann' ? 'vol_returns' : m === 'beta' ? 'beta_returns' : m === 'max_drawdown' ? 'drawdown_days' : 'var_returns';
  const v = mins[k];
  return typeof v === 'number' ? v : null;
}

// ── B12 neutral scale (Faible · Moyen · Élevé), thresholds of b12 §3 ─────────
export type ScaleKind = 'vol' | 'drawdown' | 'var1m' | 'var1d';
export type Level = 'low' | 'mid' | 'high';
/** [low/mid boundary, mid/high boundary, axis end] in % (drawdown as positive depth). */
export const SCALE: Record<ScaleKind, [number, number, number]> = {
  vol: [10, 20, 30],
  drawdown: [10, 25, 40],
  var1m: [5, 10, 15],
  var1d: [1.5, 3, 4.5],
};

/** pct = the figure in % (drawdown: its depth, positive). Boundaries belong to the middle level. */
export function level(kind: ScaleKind, pct: number): Level {
  const [a, b] = SCALE[kind];
  const v = Math.abs(pct);
  return v < a ? 'low' : v > b ? 'high' : 'mid';
}

/** Marker position 0..1 on the linear axis, clamped to the ends. */
export function scalePos(kind: ScaleKind, pct: number): number {
  return Math.max(0, Math.min(1, Math.abs(pct) / SCALE[kind][2]));
}

export function scaleKindOf(m: Metric): ScaleKind | null {
  return m === 'vol_ann' ? 'vol' : m === 'max_drawdown' ? 'drawdown'
    : m === 'var95_1m' || m === 'cvar95_1m' ? 'var1m' : m === 'var95_1d' || m === 'cvar95_1d' ? 'var1d' : null;
}

// ── Formats ────────────────────────────────────────────────────────────────
/** A fraction as "12 %" (≥ 10) or "7,4 %"; signed with U+2212 when negative. */
export function pctOf(frac: number, lang: Lang, dec?: number): string {
  const p = frac * 100;
  const d = dec ?? (Math.abs(p) >= 10 ? 0 : 1);
  const r = Math.round(Math.abs(p) * 10 ** d) / 10 ** d;
  let s = r.toFixed(d);
  if (lang === 'fr') s = s.replace('.', ',');
  return `${p < 0 && r !== 0 ? MINUS : ''}${s}${lang === 'fr' ? NNBSP : ''}%`;
}

/** Beta "0,82". */
export function betaOf(v: number, lang: Lang): string {
  const s = v.toFixed(2);
  return (v < 0 ? MINUS : '') + (lang === 'fr' ? s.replace('-', '').replace('.', ',') : s.replace('-', ''));
}

export type BetaWord = 'less' | 'same' | 'more';
export function betaWord(v: number): BetaWord {
  return v < 0.95 ? 'less' : v > 1.05 ? 'more' : 'same';
}

/** Signed percentage points of a return ("+12,8 pts", "−7,0 pts", "0 pt"): G7 rows and the currency-effect tile. */
export function pointsOf(frac: number, lang: Lang): string {
  const r = Math.round(frac * 1000) / 10;
  if (r === 0) return lang === 'fr' ? `0${NNBSP}pt` : '0 pts';
  let s = Math.abs(r).toFixed(1);
  if (lang === 'fr') s = s.replace('.', ',');
  return `${r < 0 ? MINUS : '+'}${s}${NNBSP}${lang === 'fr' ? 'pts' : 'pts'}`;
}

/** Return as the C5 signed percent of a fraction. */
export function returnText(frac: number, lang: Lang): string {
  return formatChangePct(frac * 100, lang);
}

/** −1 / 0 / 1 at the shown precision (0,0 % → flat, no colour). */
export function dirOf(frac: number | null): -1 | 0 | 1 {
  if (frac === null) return 0;
  const r = Math.round(frac * 1000);
  return r === 0 ? 0 : r > 0 ? 1 : -1;
}

// ── Drawdown (G1, P8) ──────────────────────────────────────────────────────
/** Deepest point of the series: its depth and date. */
export function deepest(dd: [string, number][]): { d: string; v: number } | null {
  let best: { d: string; v: number } | null = null;
  for (const [d, v] of dd) if (!best || v < best.v) best = { d, v };
  return best;
}

/** Peak before the deepest point (last 0 before it) — the "entre le {date1} et le {date2}" of B12. */
export function peakBefore(dd: [string, number][], troughDate: string): string | null {
  let peak: string | null = null;
  for (const [d, v] of dd) {
    if (d > troughDate) break;
    if (v >= 0) peak = d;
  }
  return peak ?? dd[0]?.[0] ?? null;
}

/** Value-axis ticks for the drawdown: 0 and two round steps down to the deepest point. */
export function ddTicks(min: number): number[] {
  const depth = Math.abs(min) * 100;
  if (depth < 0.5) return [0];
  const steps = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100];
  const step = steps.find((s) => s * 2 >= depth) ?? 100;
  return [0, -step / 100, -(2 * step) / 100];
}

// ── Concentration ──────────────────────────────────────────────────────────
export const THRESHOLD_MIN = 5;
export const THRESHOLD_MAX = 100;
export function validThreshold(text: string): number | null {
  if (!/^\d{1,3}$/.test(text)) return null;
  const n = Number(text);
  return n >= THRESHOLD_MIN && n <= THRESHOLD_MAX ? n : null;
}
/** Keypad typing for the threshold: digits only, ≤ 3, no leading zero. */
export function typeThreshold(text: string, key: string): string {
  if (key === 'del') return text.slice(0, -1);
  if (!/^\d$/.test(key)) return text;
  const next = (text === '0' ? '' : text) + key;
  return next.length > 3 || Number(next) > THRESHOLD_MAX ? text : next;
}

// ── Exposures (B11 without donut) ───────────────────────────────────────────
export type ExpAxis = 'class' | 'currency' | 'country';
/** Class axis: API classes → the G4 class names (etf + index proxy = Fonds), bank accounts "cash" / "momo" kept apart; merged, sorted by share. */
export function exposureRows(r: Risk, axis: ExpAxis): ExpItem[] {
  const items = (r.exposures?.[axis] ?? []).filter((x) => x.share > 0);
  const merged = new Map<string, ExpItem>();
  for (const x of items) {
    const k = axis === 'class' ? (x.key === 'cash' || x.key === 'momo' ? x.key : classKey(x.key)) : x.key;
    const m = merged.get(k);
    merged.set(k, m ? { key: k, value_ref: m.value_ref + x.value_ref, share: m.share + x.share } : { ...x, key: k });
  }
  return [...merged.values()].sort((a, b) => b.share - a.share);
}

// ── Performance (API.md §2.8) ──────────────────────────────────────────────
export type Period = '1M' | 'YTD' | 'ITD' | 'custom';
export const PERIODS: readonly Period[] = ['1M', 'YTD', 'ITD', 'custom'];
export type Contribution = {
  key: string; name: string | null; avg_weight: number | null; return_local: number | null; return_ref: number | null;
  contribution: number | null; currency_effect: number | null;
};
export type Performance = {
  period: '1M' | 'YTD' | '1Y' | 'ITD' | 'custom';
  start: string | null; end: string | null; ref_currency?: string;
  twr: number | null; irr: number | null; annualised: boolean; pnl_ref: number | null;
  status: 'ok' | 'insufficient' | 'pending';
  contributions: { instrument: Contribution[]; class: Contribution[] };
  currency_effect_total: number | null;
};

export type G7Row = { key: string; name: string; value: number; other?: boolean };
export const G7_MAX = 6;

/** Rows sorted by contribution descending; max 6 + "Autres" (net value of the rest). Zero rows kept (shown "0 pt"). */
export function g7Rows(items: Contribution[], nameOf: (c: Contribution) => string): G7Row[] {
  const rows = items.filter((x) => x.contribution !== null && Number.isFinite(x.contribution))
    .map((x) => ({ key: x.key, name: nameOf(x), value: x.contribution as number }))
    .sort((a, b) => b.value - a.value);
  if (rows.length <= G7_MAX + 1) return rows;
  // keep the 3 largest gains and the 3 largest losses visible, net the middle into "Autres"
  const byAbs = [...rows].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const keep = new Set(byAbs.slice(0, G7_MAX).map((x) => x.key));
  const kept = rows.filter((x) => keep.has(x.key));
  const rest = rows.filter((x) => !keep.has(x.key)).reduce((s, x) => s + x.value, 0);
  return [...kept, { key: 'other', name: '', value: rest, other: true }].sort((a, b) => b.value - a.value);
}

/** Bar length in dp: |value| / max |value| × half width (G7 §2). */
export function barLength(v: number, max: number, half: number): number {
  return max > 0 ? (Math.abs(v) / max) * half : 0;
}

/** Best helper and worst drag for the summary sentence (named rows only). */
export function bestWorst(rows: G7Row[]): { best: G7Row | null; worst: G7Row | null } {
  const named = rows.filter((x) => !x.other);
  const best = named.length && named[0].value > 0 ? named[0] : null;
  const last = named[named.length - 1];
  const worst = last && last.value < 0 ? last : null;
  return { best, worst };
}

/** Custom period: from < to, to ≤ today, ≤ 731 days (API: get_performance_custom). */
export function customError(from: string | null, to: string | null, today: string): 'order' | 'future' | 'long' | null {
  if (!from || !to) return null;
  if (to > today) return 'future';
  if (from >= to) return 'order';
  const days = (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000;
  return days > 731 ? 'long' : null;
}

/** ISO day minus n days. */
export function minusDays(d: string, n: number): string {
  return new Date(Date.parse(d + 'T00:00:00Z') - n * 86_400_000).toISOString().slice(0, 10);
}
