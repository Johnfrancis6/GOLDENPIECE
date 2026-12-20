/** Bank-card OCR parser (ARCHITECTURE §6.3). Pure functions, no I/O, no logging:
 * the full PAN only ever lives in the caller's variable and is dropped on
 * confirm / leave. Only `bin6`, `last4`, `brand` leave the device. */

export type Brand = 'visa' | 'mastercard' | 'amex' | 'other';
export type CardSummary = { bin6: string; last4: string; brand: Brand };

/** Letters OCR confuses with digits; mapped only inside a digit-like token. */
const LOOKALIKE: Record<string, string> = { O: '0', o: '0', D: '0', Q: '0', I: '1', l: '1', '|': '1', S: '5', s: '5', B: '8', Z: '2', z: '2' };
const DIGITISH = /^[0-9OoDQIl|SsBZz]+$/;

/** Map look-alike letters to digits in a token made only of digits and
 * look-alikes. `context` = a neighbouring token holds a digit: then a token of
 * look-alikes only ("SSSS", "llll") is read as digits too. */
export function normaliseToken(tok: string, context = false): string | null {
  const t = tok.replace(/[.\-–—_·•]/g, '');
  if (!t || !DIGITISH.test(t)) return null;
  const digits = (t.match(/[0-9]/g) ?? []).length;
  // a word made only of look-alikes ("SOS", "BIZ") is text unless numbers surround it
  if (digits === 0 && !(context && t.length >= 3 && t.length <= 6)) return null;
  return t.replace(/[^0-9]/g, (ch) => LOOKALIKE[ch] ?? ch);
}

export function luhn(pan: string): boolean {
  if (!/^[0-9]{12,19}$/.test(pan)) return false;
  let sum = 0;
  for (let i = 0; i < pan.length; i++) {
    let d = pan.charCodeAt(pan.length - 1 - i) - 48;
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Brand from IIN ranges (Visa 4; Mastercard 51-55, 2221-2720; Amex 34/37). */
export function brandOf(pan: string): Brand {
  if (/^3[47]/.test(pan)) return 'amex';
  if (pan[0] === '4') return 'visa';
  const two = Number(pan.slice(0, 2));
  const four = Number(pan.slice(0, 4));
  if ((two >= 51 && two <= 55) || (four >= 2221 && four <= 2720)) return 'mastercard';
  return 'other';
}

const LENGTHS: Record<Brand, number[]> = { visa: [13, 16, 19], mastercard: [16], amex: [15], other: [13, 14, 15, 16, 17, 18, 19] };

/** Major industry identifiers of payment cards: 2 (Mastercard 2-series), 3
 * (Amex, JCB, Diners), 4, 5, 6 (Discover, UnionPay, Maestro). Others (0, 1,
 * 7-9: account numbers, serials) are never read as a card. */
const MII = /^[2-6]/;

/** A plausible PAN: 13-19 digits, payment MII, Luhn, length allowed for its brand. */
export function isPan(pan: string): boolean {
  if (!/^[0-9]{13,19}$/.test(pan) || !MII.test(pan) || !luhn(pan)) return false;
  const brand = brandOf(pan);
  if (brand === 'other' && pan[0] === '2') return false; // 2 outside 2221-2720
  return LENGTHS[brand].includes(pan.length);
}

/** Group layouts accepted as a card number (§6.3 step 2). */
const LAYOUTS: number[][] = [[4, 4, 4, 4], [4, 4, 4, 4, 3], [4, 6, 5]];

function tokensOf(line: string): (string | null)[] {
  // separators alone (" . ", " - ") are not tokens
  const raw = line.split(/\s+/).filter((x) => x.replace(/[.\-–—_·•]/g, ''));
  const out = raw.map((x) => normaliseToken(x));
  // context spreads along a run of number groups ("4lll llll llll llll")
  for (let changed = true; changed;) {
    changed = false;
    raw.forEach((x, i) => {
      if (out[i] != null || (out[i - 1] == null && out[i + 1] == null)) return;
      out[i] = normaliseToken(x, true);
      if (out[i] != null) changed = true;
    });
  }
  return out;
}

function eq(a: number[], b: number[]) { return a.length === b.length && a.every((x, i) => x === b[i]); }

/** Candidate PANs in one OCR line, in reading order. */
function candidatesIn(line: string): string[] {
  const toks = tokensOf(line);
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const one = toks[i];
    if (one && one.length >= 13 && one.length <= 19) out.push(one);
    for (const lay of LAYOUTS) {
      const run = toks.slice(i, i + lay.length);
      if (run.length === lay.length && run.every((x) => x !== null)
        && eq(run.map((x) => (x as string).length), lay)) out.push(run.join(''));
    }
  }
  return out;
}

/** The first plausible PAN in the OCR output of one frame, or null. Lines are
 * tried one by one, then the whole frame joined (ML Kit sometimes splits groups
 * across lines). */
export function parseFrame(lines: string[]): string | null {
  for (const line of lines) {
    for (const c of candidatesIn(line)) if (isPan(c)) return c;
  }
  const joined = lines.join(' ');
  for (const c of candidatesIn(joined)) if (isPan(c)) return c;
  return null;
}

/** Stability: the same PAN in 3 of the last 5 frames (§6.3 step 4). */
export class StableReader {
  private frames: (string | null)[] = [];
  constructor(private need = 3, private window = 5) {}
  push(pan: string | null): string | null {
    this.frames.push(pan);
    if (this.frames.length > this.window) this.frames.shift();
    if (!pan) return null;
    const n = this.frames.filter((x) => x === pan).length;
    return n >= this.need ? pan : null;
  }
  reset() { this.frames = []; }
}

/** Display groups for a PAN: Amex 4-6-5, others by 4. */
export function groupsOf(pan: string): number[] {
  if (brandOf(pan) === 'amex' && pan.length === 15) return [4, 6, 5];
  const g: number[] = [];
  for (let i = 0; i < pan.length; i += 4) g.push(Math.min(4, pan.length - i));
  return g;
}

function grouped(s: string, groups: number[]): string {
  const parts: string[] = [];
  let i = 0;
  for (const n of groups) { if (i >= s.length) break; parts.push(s.slice(i, i + n)); i += n; }
  return parts.join(' ');
}

/** "4111 11•• •••• 1111": 6 first + 4 last visible. */
export function maskPan(pan: string): string {
  const mid = pan.length - 10;
  const masked = pan.slice(0, 6) + '•'.repeat(Math.max(0, mid)) + pan.slice(-4);
  return grouped(masked, groupsOf(pan));
}

/** Manual entry (C2 card number): digits only, max 19, spaced like the card. */
export function formatManual(input: string): string {
  const d = input.replace(/[^0-9]/g, '').slice(0, 19);
  return grouped(d, /^3[47]/.test(d) ? [4, 6, 5] : [4, 4, 4, 4, 3]);
}

export function digitsOf(input: string): string { return input.replace(/[^0-9]/g, '').slice(0, 19); }

export type ManualCheck = 'empty' | 'short' | 'invalid' | 'ok';
export function checkManual(input: string): ManualCheck {
  const d = digitsOf(input);
  if (!d) return 'empty';
  if (d.length < 13) return 'short';
  return isPan(d) ? 'ok' : 'invalid';
}

/** What is sent to `api.save_card` (never the full number). */
export function summarise(pan: string): CardSummary {
  return { bin6: pan.slice(0, 6), last4: pan.slice(-4), brand: brandOf(pan) };
}

/** Sentry `beforeSend` scrub: any 13-19 digit run (spaces allowed) is dropped. */
export function scrubPan(s: string): string {
  return s.replace(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g, '[card]');
}
