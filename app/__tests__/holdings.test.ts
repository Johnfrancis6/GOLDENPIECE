import {
  DEBT_ORDER, RE_ORDER, bpToText, debtArgs, firstOf, minorToText, outboxRowKey, parseRateBp, realEstateArgs, validateDebt,
  validateRealEstate, validateValuation, valuationArgs, type DebtInput, type RealEstateInput,
} from '../src/lib/holdings';
import { monthGrid } from '../src/screens/placements/FormPieces';

const TODAY = '2026-12-01';
const RE: RealEstateInput = { id: null, rowVersion: null, name: ' Appartement Cocody ', country: 'CI', currency: 'XOF', valueText: '45 000 000', valuedOn: '2026-11-20' };
const DEBT: DebtInput = {
  id: null, rowVersion: null, name: 'Prêt immobilier', lender: ' Banque Lagune ', currency: 'XOF', balanceText: '18 400 000', rateText: '6,5',
  paymentText: '85 000', start: '2022-01-15', end: '2041-01-15', principalMinor: null,
};

describe('P4 real estate (B8.3)', () => {
  test('new property needs name, value and a date not in the future', () => {
    expect(validateRealEstate(RE, TODAY)).toEqual({});
    expect(validateRealEstate({ ...RE, name: '  ', valueText: '', valuedOn: null }, TODAY)).toEqual({ name: 'required', value: 'required', date: 'required' });
    expect(validateRealEstate({ ...RE, valuedOn: '2026-12-02' }, TODAY).date).toBe('future');
    expect(validateRealEstate({ ...RE, valueText: '12,5' }, TODAY).value).toBe('invalid'); // F CFA has no decimals
    expect(validateRealEstate({ ...RE, name: 'x'.repeat(81) }, TODAY).name).toBe('long');
    expect(firstOf(RE_ORDER, { date: 'required', value: 'required' })).toBe('value');
  });

  test('editing: only the name is required; a typed estimate is checked on its own', () => {
    const ed = { ...RE, id: 'p1', rowVersion: 3, valueText: '', valuedOn: null };
    expect(validateRealEstate(ed, TODAY)).toEqual({});
    expect(validateValuation('48000000', TODAY, 'XOF', TODAY)).toEqual({});
    expect(validateValuation('1200,50', '2026-11-01', 'EUR', TODAY)).toEqual({});
  });

  test('outbox args: create carries the first valuation; edit carries base_version, no value', () => {
    expect(realEstateArgs('new-id', RE)).toEqual({ id: 'new-id', name: 'Appartement Cocody', country: 'CI', currency: 'XOF', value_minor: 45000000, valued_on: '2026-11-20' });
    expect(realEstateArgs('ignored', { ...RE, id: 'p1', rowVersion: 3 })).toEqual({ id: 'p1', name: 'Appartement Cocody', country: 'CI', currency: 'XOF', base_version: 3 });
    expect(valuationArgs('p1', '210 000,5', '2026-11-30', 'EUR')).toEqual({ real_estate_id: 'p1', value_minor: 21000050, valued_on: '2026-11-30' });
  });
});

describe('P5 debt (B8.3)', () => {
  test('rate typed in percent → basis points (≤ 100 %, 2 decimals)', () => {
    expect(parseRateBp('6,5')).toBe(650);
    expect(parseRateBp('0.25')).toBe(25);
    expect(parseRateBp('')).toBeNull();
    expect(parseRateBp('101')).toBe('invalid');
    expect(parseRateBp('6,555')).toBe('invalid');
    expect(bpToText(650, 'fr')).toBe('6,5');
    expect(bpToText(null, 'en')).toBe('');
  });

  test('validation: name and balance required, dates ordered, start not in the future', () => {
    expect(validateDebt(DEBT, TODAY)).toEqual({});
    expect(validateDebt({ ...DEBT, name: '', balanceText: '' }, TODAY)).toEqual({ name: 'required', balance: 'required' });
    expect(validateDebt({ ...DEBT, end: '2021-01-01' }, TODAY).end).toBe('order');
    expect(validateDebt({ ...DEBT, start: '2027-01-01', end: null }, TODAY).start).toBe('future');
    expect(validateDebt({ ...DEBT, rateText: '150' }, TODAY).rate).toBe('invalid');
    expect(firstOf(DEBT_ORDER, { end: 'order', rate: 'invalid' })).toBe('rate');
  });

  test('outbox args: lender trimmed, principal never below the balance, optional fields null', () => {
    expect(debtArgs('d-new', DEBT)).toEqual({
      id: 'd-new', name: 'Prêt immobilier', lender: 'Banque Lagune', currency: 'XOF', principal_minor: 18400000, balance_minor: 18400000,
      annual_rate_bp: 650, monthly_payment_minor: 85000, start_date: '2022-01-15', end_date: '2041-01-15', base_version: null,
    });
    const ed = debtArgs('x', { ...DEBT, id: 'd1', rowVersion: 2, principalMinor: 25000000, lender: '', rateText: '', paymentText: '', start: null, end: null });
    expect(ed).toMatchObject({ id: 'd1', lender: null, principal_minor: 25000000, annual_rate_bp: null, monthly_payment_minor: null, start_date: null, base_version: 2 });
    expect(debtArgs('x', { ...DEBT, currency: 'EUR', balanceText: '1234,56', principalMinor: 1000 }).principal_minor).toBe(123456);
  });
});

describe('B18 shared pieces', () => {
  test('minor units ↔ field text', () => {
    expect(minorToText(45000000, 'XOF', 'fr')).toBe('45000000');
    expect(minorToText(123450, 'EUR', 'fr')).toBe('1234,5');
    expect(minorToText(100, 'USD', 'en')).toBe('1');
  });

  test('outbox row key: instrument, property or debt id', () => {
    expect(outboxRowKey('add_trade', { instrument_id: 'SPY' })).toBe('SPY');
    expect(outboxRowKey('upsert_real_estate', { id: 'p1' })).toBe('p1');
    expect(outboxRowKey('add_valuation', { real_estate_id: 'p1' })).toBe('p1');
    expect(outboxRowKey('upsert_debt', { id: 'd1' })).toBe('d1');
    expect(outboxRowKey('set_category', { tx_id: 't' })).toBeNull();
  });

  test('month grid starts on Monday (Dec 2026 starts on a Tuesday)', () => {
    const g = monthGrid(2026, 11);
    expect(g[0]).toBeNull();
    expect(g[1]).toBe('2026-12-01');
    expect(g.length % 7).toBe(0);
  });
});
