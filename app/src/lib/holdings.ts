/**
 * P4 real estate + P5 debt (B8.3, blocks/b18-form.md): local validation and
 * the outbox args of `upsert_real_estate`, `add_valuation`, `upsert_debt`
 * (API.md §2.4 / §2.11; server routes migration 20261206000100, upsert_debt
 * since B4). Pure, tested in holdings.test.ts.
 */
import { exponent } from './money';
import { TRADE_CURRENCIES, parseDecimal, toMinor, type TradeCurrency } from './trade';

export const NAME_MAX = 80;
/** A rate is typed in percent with ≤ 2 decimals; the server keeps basis points 0 … 10 000. */
export const RATE_DECIMALS = 2;
export const RATE_MAX_BP = 10_000;

export type FieldError = 'required' | 'invalid' | 'future' | 'long' | 'order';

// ── P4 real estate ────────────────────────────────────────────────────────
export type RealEstateInput = {
  /** null = new property */
  id: string | null; rowVersion: number | null;
  name: string; country: string | null; currency: TradeCurrency;
  /** new property: first valuation (required); edit: not used (Nouvelle estimation has its own sheet) */
  valueText: string; valuedOn: string | null;
};
export type RealEstateErrors = Partial<Record<'name' | 'value' | 'date', FieldError>>;
export const RE_ORDER = ['name', 'value', 'date'] as const;

export function validateRealEstate(x: RealEstateInput, today: string): RealEstateErrors {
  const e: RealEstateErrors = {};
  const n = x.name.trim();
  if (!n) e.name = 'required';
  else if (n.length > NAME_MAX) e.name = 'long';
  if (x.id === null) Object.assign(e, validateValuation(x.valueText, x.valuedOn, x.currency, today));
  return e;
}

export function validateValuation(valueText: string, date: string | null, currency: string, today: string): Pick<RealEstateErrors, 'value' | 'date'> {
  const e: Pick<RealEstateErrors, 'value' | 'date'> = {};
  if (!valueText.trim()) e.value = 'required';
  else if (parseDecimal(valueText, exponent(currency)) === null) e.value = 'invalid';
  if (!date) e.date = 'required';
  else if (date > today) e.date = 'future';
  return e;
}

export function realEstateArgs(id: string, x: RealEstateInput): Record<string, unknown> {
  const a: Record<string, unknown> = { id: x.id ?? id, name: x.name.trim(), country: x.country, currency: x.currency };
  if (x.id === null) {
    a.value_minor = toMinor(parseDecimal(x.valueText, exponent(x.currency)) as number, x.currency);
    a.valued_on = x.valuedOn;
  } else {
    a.base_version = x.rowVersion;
  }
  return a;
}

export function valuationArgs(realEstateId: string, valueText: string, date: string, currency: string): Record<string, unknown> {
  return { real_estate_id: realEstateId, value_minor: toMinor(parseDecimal(valueText, exponent(currency)) as number, currency), valued_on: date };
}

// ── P5 debt ───────────────────────────────────────────────────────────────
export type DebtInput = {
  id: string | null; rowVersion: number | null;
  name: string; lender: string; currency: TradeCurrency;
  balanceText: string; rateText: string; paymentText: string;
  start: string | null; end: string | null;
  /** principal kept from the server on edit (the form does not show it, B18 P5 fields) */
  principalMinor: number | null;
};
export type DebtErrors = Partial<Record<'name' | 'lender' | 'balance' | 'rate' | 'payment' | 'start' | 'end', FieldError>>;
export const DEBT_ORDER = ['name', 'lender', 'balance', 'rate', 'payment', 'start', 'end'] as const;

/** "6,5" → 650 bp; null when empty, NaN-like when not a number in 0 … 100 %. */
export function parseRateBp(text: string): number | null | 'invalid' {
  if (!text.trim()) return null;
  const v = parseDecimal(text, RATE_DECIMALS);
  if (v === null) return 'invalid';
  const bp = Math.round(v * 100);
  return bp > RATE_MAX_BP ? 'invalid' : bp;
}

export function validateDebt(x: DebtInput, today: string): DebtErrors {
  const e: DebtErrors = {};
  const n = x.name.trim();
  const dec = exponent(x.currency);
  if (!n) e.name = 'required';
  else if (n.length > NAME_MAX) e.name = 'long';
  if (x.lender.trim().length > NAME_MAX) e.lender = 'long';
  if (!x.balanceText.trim()) e.balance = 'required';
  else if (parseDecimal(x.balanceText, dec) === null) e.balance = 'invalid';
  if (parseRateBp(x.rateText) === 'invalid') e.rate = 'invalid';
  if (x.paymentText.trim() && parseDecimal(x.paymentText, dec) === null) e.payment = 'invalid';
  if (x.start && x.start > today) e.start = 'future';
  if (x.start && x.end && x.end < x.start) e.end = 'order';
  return e;
}

export function debtArgs(id: string, x: DebtInput): Record<string, unknown> {
  const dec = exponent(x.currency);
  const balance = toMinor(parseDecimal(x.balanceText, dec) as number, x.currency);
  const rate = parseRateBp(x.rateText);
  const pay = x.paymentText.trim() ? toMinor(parseDecimal(x.paymentText, dec) as number, x.currency) : null;
  return {
    id: x.id ?? id, name: x.name.trim(), lender: x.lender.trim() || null, currency: x.currency,
    // the server needs a principal ≥ 0; the form does not ask it: keep the stored one, never below what is still owed
    principal_minor: Math.max(x.principalMinor ?? 0, balance), balance_minor: balance,
    annual_rate_bp: typeof rate === 'number' ? rate : null, monthly_payment_minor: pay,
    start_date: x.start, end_date: x.end, base_version: x.id ? x.rowVersion : null,
  };
}

export function firstOf<K extends string>(order: readonly K[], e: Partial<Record<K, unknown>>): K | null {
  return order.find((k) => e[k]) ?? null;
}

/** Minor units → the text a field shows ("45 000 000" typed form, no grouping: "45000000", "1234,5"). */
export function minorToText(minor: number, currency: string, lang: 'fr' | 'en'): string {
  const dec = exponent(currency);
  let s = dec ? (minor / 10 ** dec).toFixed(dec).replace(/\.?0+$/, '') : String(minor);
  if (lang === 'fr') s = s.replace('.', ',');
  return s;
}

export function bpToText(bp: number | null, lang: 'fr' | 'en'): string {
  if (bp === null) return '';
  const s = String(bp / 100);
  return lang === 'fr' ? s.replace('.', ',') : s;
}

export function isFormCurrency(c: string | null | undefined): c is TradeCurrency {
  return !!c && (TRADE_CURRENCIES as readonly string[]).includes(c);
}

/** Which outbox rpcs belong to P1 rows, and the row id each one touches. */
export const P1_RPCS = ['add_trade', 'upsert_real_estate', 'add_valuation', 'upsert_debt'] as const;
export type P1Rpc = (typeof P1_RPCS)[number];
export function outboxRowKey(rpc: string, args: Record<string, unknown>): string | null {
  if (rpc === 'add_trade') return args.instrument_id ? String(args.instrument_id) : null;
  if (rpc === 'upsert_real_estate' || rpc === 'upsert_debt') return args.id ? String(args.id) : null;
  if (rpc === 'add_valuation') return args.real_estate_id ? String(args.real_estate_id) : null;
  return null;
}
