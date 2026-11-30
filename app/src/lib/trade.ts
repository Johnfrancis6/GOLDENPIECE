/**
 * P3 add trade (B8.2, blocks/b18-form.md): decimal fields typed with "," or
 * ".", local validation (required fields, sale > held), the live total, and
 * the `add_trade` outbox args (API.md §2.4 / §2.11; server route migration
 * 20261205000100). Pure, tested in trade.test.ts.
 */
import { exponent } from './money';

export type Side = 'buy' | 'sell';
export type TradeCurrency = 'XOF' | 'XAF' | 'EUR' | 'USD';
export const TRADE_CURRENCIES: readonly TradeCurrency[] = ['XOF', 'XAF', 'EUR', 'USD'];
export type Instrument = { id: string; name: string; class: string; currency: string; proxy_of: string | null };

export const QTY_DECIMALS = 8;

/** "1 234,5" / "1,234.5" / "0.0125" → number; null when empty or not a positive number. */
export function parseDecimal(text: string, maxDecimals: number): number | null {
  let s = text.replace(/[\s  ]/g, '');
  if (!s) return null;
  // "1,234.5": comma as thousands when a dot follows; otherwise the comma is the decimal mark
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  if (!/^\d+(\.\d*)?$/.test(s)) return null;
  const [, frac = ''] = s.split('.');
  if (frac.length > maxDecimals) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Keep only digits and one decimal mark while typing (the mark the user typed). */
export function cleanDecimal(text: string, maxDecimals: number): string {
  let out = '', mark = false, dec = 0;
  for (const ch of text) {
    if (ch >= '0' && ch <= '9') {
      if (mark) { if (dec >= maxDecimals) continue; dec++; }
      out += ch;
    } else if ((ch === ',' || ch === '.') && !mark && maxDecimals > 0) {
      mark = true; out += out ? ch : '0' + ch;
    }
  }
  return out.slice(0, 24);
}

/** Major units typed for a price → integer minor units of the currency (half-up on extra decimals). */
export function toMinor(major: number, currency: string): number {
  return Math.round(major * 10 ** exponent(currency));
}

/** Currency the price is typed in: an existing position's, else the instrument's when the app supports it, else the user's reference. */
export function priceCurrency(instr: Pick<Instrument, 'currency'> | null, positionCurrency: string | null, ref: string): TradeCurrency {
  const ok = (c: string | null | undefined): c is TradeCurrency => !!c && (TRADE_CURRENCIES as readonly string[]).includes(c);
  if (ok(positionCurrency)) return positionCurrency;
  if (instr && ok(instr.currency)) return instr.currency;
  return ok(ref) ? ref : 'XOF';
}

/** Purchase: quantity × price + fees; sale: quantity × price − fees (never below 0). Minor units. */
export function tradeTotal(side: Side, qty: number | null, priceMinor: number | null, feesMinor: number | null): number | null {
  if (qty === null || priceMinor === null) return null;
  const gross = Math.round(qty * priceMinor);
  const fees = feesMinor ?? 0;
  return side === 'buy' ? gross + fees : Math.max(0, gross - fees);
}

export type TradeInput = {
  side: Side; instrument: Instrument | null; date: string | null; qtyText: string; priceText: string; feesText: string;
  currency: TradeCurrency; held: number;
};
export type TradeErrors = Partial<Record<'instrument' | 'date' | 'qty' | 'price' | 'fees', TradeErrorKey>>;
export type TradeErrorKey = 'required' | 'invalid' | 'held' | 'future';
export const FIELD_ORDER = ['instrument', 'date', 'qty', 'price', 'fees'] as const;

/** Local checks (B18 §2): required fields, positive numbers, date not in the future, sale ≤ held. */
export function validateTrade(x: TradeInput, today: string): TradeErrors {
  const e: TradeErrors = {};
  if (!x.instrument) e.instrument = 'required';
  if (!x.date) e.date = 'required';
  else if (x.date > today) e.date = 'future';
  const dec = exponent(x.currency);
  const qty = parseDecimal(x.qtyText, QTY_DECIMALS);
  if (!x.qtyText.trim()) e.qty = 'required';
  else if (qty === null || qty <= 0) e.qty = 'invalid';
  else if (x.side === 'sell' && qty > x.held + 1e-9) e.qty = 'held';
  const price = parseDecimal(x.priceText, Math.max(dec, 6));
  if (!x.priceText.trim()) e.price = 'required';
  else if (price === null) e.price = 'invalid';
  if (x.feesText.trim() && parseDecimal(x.feesText, dec) === null) e.fees = 'invalid';
  return e;
}

export function firstError(e: TradeErrors): (typeof FIELD_ORDER)[number] | null {
  return FIELD_ORDER.find((k) => e[k]) ?? null;
}

/** Outbox args for `add_trade` (the outbox client_id is the idempotency key; `id` is the trade's own id). */
export function tradeArgs(id: string, x: TradeInput): Record<string, unknown> {
  const qty = parseDecimal(x.qtyText, QTY_DECIMALS) as number;
  const price = parseDecimal(x.priceText, 6) as number;
  const fees = x.feesText.trim() ? parseDecimal(x.feesText, exponent(x.currency)) ?? 0 : 0;
  return {
    id, instrument_id: x.instrument?.id, side: x.side, trade_date: x.date, quantity: qty,
    price_minor: toMinor(price, x.currency), currency: x.currency, fees_minor: toMinor(fees, x.currency),
  };
}

/** Today in the user's zone as YYYY-MM-DD. */
export function isoDay(at: Date, tz: string): string {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  return f.format(at);
}
