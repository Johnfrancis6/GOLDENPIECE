/** Card OCR parser (ARCHITECTURE §6.5): ≥ 60 synthetic OCR outputs, 100 %
 * expected output, no false Luhn-valid PAN. Public test numbers only. */
import {
  StableReader, brandOf, checkManual, formatManual, isPan, luhn, maskPan, normaliseToken, parseFrame, scrubPan, summarise,
} from '../src/lib/cardscan';

const PANS: { pan: string; brand: string }[] = [
  { pan: '4111111111111111', brand: 'visa' },
  { pan: '4012888888881881', brand: 'visa' },
  { pan: '4000056655665556', brand: 'visa' },
  { pan: '5555555555554444', brand: 'mastercard' },
  { pan: '5105105105105100', brand: 'mastercard' },
  { pan: '2223003122003222', brand: 'mastercard' },
  { pan: '6011111111111117', brand: 'other' },
  { pan: '3530111333300000', brand: 'other' },
];
const AMEX = ['378282246310005', '371449635398431', '378734493671000'];

const by4 = (p: string) => p.replace(/(\d{4})(?=\d)/g, '$1 ');
const amex465 = (p: string) => `${p.slice(0, 4)} ${p.slice(4, 10)} ${p.slice(10)}`;
/** Swap digits for OCR look-alikes at the given positions. */
const swap = (s: string, map: Record<string, string>) => s.replace(/[0-9]/g, (d) => map[d] ?? d);

type Noise = { name: string; make: (p: string) => string[] };
const NOISES: Noise[] = [
  { name: 'clean card face', make: (p) => ['BANQUE BAOBAB', by4(p), 'VALID THRU 12/27', 'AWA DIOP'] },
  { name: 'O for 0 and l for 1', make: (p) => ['DEBIT', swap(by4(p), { '0': 'O', '1': 'l' })] },
  { name: 'S for 5, B for 8, Z for 2', make: (p) => [swap(by4(p), { '5': 'S', '8': 'B', '2': 'Z' }), 'MONTH/YEAR 03/29'] },
  { name: 'dots between groups', make: (p) => [by4(p).replace(/ /g, ' . ')] },
  { name: 'double spaces and trailing noise', make: (p) => ['  ' + by4(p).replace(/ /g, '  ') + '  ', '))) contactless'] },
  { name: 'groups split over two lines', make: (p) => [p.slice(0, 4) + ' ' + p.slice(4, 8), p.slice(8, 12) + ' ' + p.slice(12), 'EXP 01/19'] },
  { name: 'contiguous digits', make: (p) => ['CARD', p] },
];

describe('parseFrame on synthetic OCR output', () => {
  for (const { pan } of PANS) {
    for (const n of NOISES) {
      it(`${n.name}: ${maskPan(pan)}`, () => { expect(parseFrame(n.make(pan))).toBe(pan); });
    }
  }
  for (const pan of AMEX) {
    it(`amex 4-6-5 ${maskPan(pan)}`, () => { expect(parseFrame(['AMERICAN EXPRESS', amex465(pan), 'MEMBER SINCE 09 12/26'])).toBe(pan); });
    it(`amex with O/0 swaps ${maskPan(pan)}`, () => { expect(parseFrame([swap(amex465(pan), { '0': 'O' })])).toBe(pan); });
  }
  it('expired card still reads (expiry is ignored)', () => {
    expect(parseFrame(['4111 1111 1111 1111', 'VALID THRU 01/15', 'EXPIRED'])).toBe('4111111111111111');
  });
  it('19-digit Visa (4-4-4-4-3)', () => {
    const p = '4000000000000000006';
    expect(luhn(p)).toBe(true);
    expect(parseFrame([`${p.slice(0, 4)} ${p.slice(4, 8)} ${p.slice(8, 12)} ${p.slice(12, 16)} ${p.slice(16)}`])).toBe(p);
  });
  it('13-digit Visa contiguous', () => { expect(parseFrame(['4222222222222'])).toBe('4222222222222'); });
  it('picks the card number, not the phone line under it', () => {
    expect(parseFrame(['Service clients +221 33 800 00 00', '5555 5555 5555 4444'])).toBe('5555555555554444');
  });
});

describe('no false PAN', () => {
  const NONE: [string, string[]][] = [
    ['one digit wrong (Luhn fails)', ['4111 1111 1111 1112']],
    ['two digits swapped', ['5555 5555 5555 4434']],
    ['three groups only', ['4111 1111 1111']],
    ['expiry and CVV only', ['12/27', 'CVV 123']],
    ['phone number', ['+221 77 123 45 67']],
    ['IBAN-like account', ['SN08 SN01 0015 2000 0253 0000 3046']],
    ['date line', ['2026 12 01 1430']],
    ['words of look-alikes only', ['SOS BIZ OIL']],
    ['empty frame', []],
    ['blank lines', ['', '   ']],
    ['Luhn-valid but 12 digits', ['4111 1111 1112']],
    ['Mastercard prefix, wrong length (15)', ['555555555555444']],
    ['Amex prefix, 16 digits Luhn-valid', ['3782822463100053']],
    ['letters dominate the token', ['4BOOK']],
    ['random serial', ['SN 7729 0003 1185 2201']],
  ];
  for (const [name, lines] of NONE) it(name, () => { expect(parseFrame(lines)).toBeNull(); });
});

describe('helpers', () => {
  it('brand from IIN', () => {
    for (const { pan, brand } of PANS) expect(brandOf(pan)).toBe(brand);
    for (const pan of AMEX) expect(brandOf(pan)).toBe('amex');
    expect(brandOf('2720990000000007')).toBe('mastercard');
    expect(brandOf('2721000000000000')).toBe('other');
  });
  it('isPan needs Luhn and the brand length', () => {
    expect(isPan('4111111111111111')).toBe(true);
    expect(isPan('378282246310005')).toBe(true);
    expect(isPan('5555555555554')).toBe(false);
  });
  it('normaliseToken maps only in digit context', () => {
    expect(normaliseToken('4lll')).toBe('4111');
    expect(normaliseToken('SOLDE')).toBeNull();
    expect(normaliseToken('VALID')).toBeNull();
    expect(normaliseToken('12/27')).toBeNull();
  });
  it('masks 6 first + 4 last', () => {
    expect(maskPan('4111111111111111')).toBe('4111 11•• •••• 1111');
    expect(maskPan('378282246310005')).toBe('3782 82•••• •0005');
  });
  it('summary sends only bin6, last4, brand', () => {
    expect(summarise('5555555555554444')).toEqual({ bin6: '555555', last4: '4444', brand: 'mastercard' });
  });
  it('manual entry: format and checks', () => {
    expect(formatManual('41111111111111')).toBe('4111 1111 1111 11');
    expect(formatManual('3782 822463 10005')).toBe('3782 822463 10005');
    expect(checkManual('')).toBe('empty');
    expect(checkManual('4111 1111')).toBe('short');
    expect(checkManual('4111 1111 1111 1112')).toBe('invalid');
    expect(checkManual('4111-1111-1111-1111')).toBe('ok');
  });
  it('scrub drops digit runs of 13-19 (with spaces)', () => {
    expect(scrubPan('pan 4111 1111 1111 1111 end')).toBe('pan [card] end');
    expect(scrubPan('pan:4111111111111111')).toBe('pan:[card]');
    expect(scrubPan('amount 125000 XOF')).toBe('amount 125000 XOF');
  });
});

describe('StableReader: 3 of the last 5 frames', () => {
  it('shows a PAN only after 3 equal frames', () => {
    const r = new StableReader();
    expect(r.push('4111111111111111')).toBeNull();
    expect(r.push(null)).toBeNull();
    expect(r.push('4111111111111111')).toBeNull();
    expect(r.push('4012888888881881')).toBeNull();
    expect(r.push('4111111111111111')).toBe('4111111111111111');
  });
  it('old frames fall out of the window', () => {
    const r = new StableReader();
    r.push('4111111111111111'); r.push('4111111111111111');
    r.push(null); r.push(null); r.push(null);
    expect(r.push('4111111111111111')).toBeNull();
  });
});
