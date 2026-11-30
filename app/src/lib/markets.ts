/**
 * P7 Marchés (S4) + B9 quote rows: pure helpers on the `api.get_markets`
 * payload (API.md §2.5). Prices are shown in the instrument's own currency
 * and unit (B9 §3), change and sparkline over 1 month (`change_30d_pct`,
 * `spark_30d`), F6 change format ("0 %" when it rounds to 0,0).
 */
import { formatChangePct, formatDate, type Lang } from './format';

export type GroupKey = 'indices' | 'metals' | 'energy' | 'agri' | 'crypto' | 'fx';
export type Freshness = 'delayed' | 'daily' | 'monthly' | 'peg';
export type Quote = {
  instrument_id: string;
  name: string;
  class: string;
  currency: string;
  unit: string | null;
  price: number;
  change_pct: number | null;
  change_30d_pct: number | null;
  spark_30d: number[];
  as_of: string;
  freshness: Freshness;
  proxy_of: string | null;
};
export type Markets = { groups: { key: GroupKey; items: Quote[] }[]; attributions: string[] };

/** S4 §2 P7 order: Indices, Métaux, Agriculture, Devises, Énergie, Crypto. */
export const GROUP_ORDER: GroupKey[] = ['indices', 'metals', 'agri', 'fx', 'energy', 'crypto'];
/** B9 §4: a quote older than 7 days says its date in the subtitle (P7). */
export const STALE_DAYS = 7;

const NNBSP = ' ';
const NBSP = ' ';
const MINUS = '−';
const SYMBOL: Record<string, string> = { USD: '$', EUR: '€', XOF: 'F', XAF: 'F', GBP: '£', NGN: '₦', GHS: 'GH₵' };
const UNIT: Record<string, string> = { oz: 'oz', bbl: 'b', t: 't', lb: 'lb' };

export function orderedGroups(m: Markets): Markets['groups'] {
  return GROUP_ORDER.map((k) => m.groups.find((g) => g.key === k)).filter((g): g is Markets['groups'][number] => !!g && g.items.length > 0);
}

/** Decimals by size: peg 3 ("655,957 F"), ≥ 1 000 none ("2 650 $/oz"), ≥ 1 two, below one four; FX rates under 10 four ("1,0889 $"). */
export function priceDecimals(q: Pick<Quote, 'price' | 'freshness'> & { class?: string }): number {
  if (q.freshness === 'peg') return 3;
  const a = Math.abs(q.price);
  if (q.class === 'fx' && a < 10) return 4;
  return a >= 1000 ? 0 : a >= 1 ? 2 : 4;
}

function number(v: number, dec: number, lang: Lang): string {
  const s = Math.abs(v).toFixed(dec);
  const [int, frac] = s.split('.');
  const g = int.replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'fr' ? NNBSP : ',');
  return (v < 0 ? MINUS : '') + g + (frac ? (lang === 'fr' ? ',' : '.') + frac : '');
}

/** "571,20 $", "2 650 $/oz", "655,957 F", "52,80 €"; EN "$571.20", "$2,650/oz". Index (no currency): points. */
export function formatPrice(q: Pick<Quote, 'price' | 'freshness' | 'currency' | 'unit' | 'class'>, lang: Lang): string {
  const num = number(q.price, priceDecimals(q), lang);
  if (q.class === 'index') return num;
  const sym = SYMBOL[q.currency] ?? q.currency;
  const unit = q.unit ? `/${UNIT[q.unit] ?? q.unit}` : '';
  const local = q.currency === 'XOF' || q.currency === 'XAF' || lang === 'fr' || sym.length > 1;
  return local ? `${num}${NBSP}${sym}${unit}` : `${sym}${num}${unit}`;
}

/** Direction of the 1-month change: flat when it rounds to 0,0 % (G2 grey line, no area). */
export function quoteDir(pct: number | null): -1 | 0 | 1 {
  if (pct === null || Math.round(pct * 10) === 0) return 0;
  return pct > 0 ? 1 : -1;
}

export function changeText(q: Pick<Quote, 'change_30d_pct'>, lang: Lang): string | null {
  return q.change_30d_pct === null ? null : formatChangePct(q.change_30d_pct, lang);
}

export function isStale(q: Pick<Quote, 'as_of' | 'freshness'>, now: number): boolean {
  if (q.freshness === 'peg' || q.freshness === 'monthly') return false;
  return now - Date.parse(q.as_of) > STALE_DAYS * 86_400_000;
}

/** The proxy ticker shown in "Proxy : SPY ≈ S&P 500" (ETF rows only). */
export function proxyTicker(q: Pick<Quote, 'proxy_of' | 'class' | 'instrument_id'>): string | null {
  return q.proxy_of && q.class === 'etf' ? q.instrument_id : null;
}

export type Subtitle =
  | { kind: 'proxy'; ticker: string; of: string }
  | { kind: 'monthly' }
  | { kind: 'peg' }
  | { kind: 'stale'; date: string }
  | null;

/** B9 §3 subtitle, P7 wording: stale wins (the date matters most), then monthly, peg, proxy. */
export function subtitle(q: Quote, now: number, tz: string, lang: Lang): Subtitle {
  if (isStale(q, now)) return { kind: 'stale', date: formatDate(new Date(q.as_of), tz, lang) };
  if (q.freshness === 'monthly') return { kind: 'monthly' };
  if (q.freshness === 'peg') return { kind: 'peg' };
  const tk = proxyTicker(q);
  return tk ? { kind: 'proxy', ticker: tk, of: q.proxy_of as string } : null;
}

/** The P7 freshness sentence uses the newest delayed quote; Home's strip (B9 §4) the oldest. */
export function latestAsOf(m: Markets, kind: 'newest' | 'oldest' = 'newest'): string | null {
  let best: string | null = null;
  for (const g of m.groups) for (const q of g.items) {
    if (q.freshness !== 'delayed') continue;
    if (!best || (kind === 'newest' ? q.as_of > best : q.as_of < best)) best = q.as_of;
  }
  return best;
}

/** The vendor keys of `attributions` (`attr.coingecko` → `coingecko`), in a stable order. */
export function attributionKeys(m: Markets): string[] {
  return [...new Set(m.attributions.map((a) => a.replace(/^attr\./, '')))].sort();
}

/** Words for the price in TalkBack ("571,20 dollars"). */
export function spokenPrice(q: Pick<Quote, 'price' | 'freshness' | 'currency' | 'unit' | 'class'>, lang: Lang): string {
  const num = number(q.price, priceDecimals(q), lang).replace(new RegExp(NNBSP, 'g'), ' ');
  if (q.class === 'index') return `${num} ${lang === 'fr' ? 'points' : 'points'}`;
  const fr: Record<string, string> = { USD: 'dollars', EUR: 'euros', XOF: 'francs CFA', XAF: 'francs CFA', GBP: 'livres', NGN: 'nairas', GHS: 'cedis' };
  const en: Record<string, string> = { USD: 'dollars', EUR: 'euros', XOF: 'CFA francs', XAF: 'CFA francs', GBP: 'pounds', NGN: 'naira', GHS: 'cedis' };
  const cur = (lang === 'fr' ? fr : en)[q.currency] ?? q.currency;
  const units: Record<string, [string, string]> = { oz: ["l'once", 'per ounce'], bbl: ['le baril', 'per barrel'], t: ['la tonne', 'per tonne'], lb: ['la livre', 'per pound'] };
  const u = q.unit ? units[q.unit] : null;
  return `${num} ${cur}${u ? ` ${lang === 'fr' ? u[0] : u[1]}` : ''}`;
}
