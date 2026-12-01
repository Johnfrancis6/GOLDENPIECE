import {
  DEMO_BANK, SEARCH_ABOVE, accountsTotal, failReason, groupAccounts, institutionCount, institutionName, institutionsFor,
  linkReducer, linkedAccount, searchInstitutions, type Account, type Consent, type LinkState,
} from '../src/lib/accounts';
import { ApiError, NetworkError } from '../src/lib/sync';

const acc = (id: string, kind: string, ref: number, name = id, institution: string | null = null): Account => ({
  id, kind, display_name: name, institution, balance: { m: ref, c: 'XOF' }, balance_ref: ref, currency: 'XOF',
});

describe('A1 groups', () => {
  it('orders groups bank → momo → card → broker and accounts by balance', () => {
    const g = groupAccounts([acc('m1', 'momo', 50), acc('b1', 'bank', 10), acc('m2', 'momo', 900), acc('x', 'weird', 5)]);
    expect(g.map((x) => x.kind)).toEqual(['bank', 'momo']);
    expect(g[0].accounts.map((a) => a.id)).toEqual(['b1', 'x']); // unknown kind falls back to bank
    expect(g[1].accounts.map((a) => a.id)).toEqual(['m2', 'm1']);
    expect(g[1].totalRef).toBe(950);
  });
  it('totals balances in the reference currency', () => {
    expect(accountsTotal([acc('a', 'bank', 2_388_300), acc('b', 'momo', -1000)])).toBe(2_387_300);
    expect(accountsTotal([])).toBe(0);
  });
  it('names institutions from the bundled list', () => {
    expect(institutionName('banque_baobab')).toBe('Banque Baobab');
    expect(institutionName('nope')).toBeNull();
    expect(institutionName(null)).toBeNull();
  });
});

describe('B21 institutions', () => {
  it('Senegal: its operators in bundled order, then its banks', () => {
    const l = institutionsFor('SN');
    expect(l.mobileMoney.map((x) => x.id)).toEqual(['teranga_mobile', 'kola_money', 'savane_pay']);
    expect(l.banks.map((x) => x.id)).toEqual(['banque_baobab', 'banque_fleuve']);
    expect(institutionCount(l)).toBe(6);
    expect(institutionCount(l) > SEARCH_ABOVE).toBe(false);
  });
  it('country without its own institutions sees all of them (diaspora)', () => {
    const l = institutionsFor('FR');
    expect(l.mobileMoney.length).toBe(6);
    expect(l.banks.length).toBe(6);
    expect(institutionCount(l) > SEARCH_ABOVE).toBe(true);
  });
  it('UEMOA country without banks keeps its operators only', () => {
    const l = institutionsFor('BJ');
    expect(l.mobileMoney.map((x) => x.id)).toEqual(['kola_money', 'savane_pay']);
    expect(l.banks).toEqual([]);
  });
  it('search is accent-insensitive and alphabetical', () => {
    const l = institutionsFor('FR');
    expect(searchInstitutions(l, 'ogooue').map((x) => x.id)).toEqual(['ogooue_money']);
    expect(searchInstitutions(l, 'EQUATEUR').map((x) => x.id)).toEqual(['banque_equateur']);
    expect(searchInstitutions(l, 'banque').map((x) => x.name)).toEqual(['Banque Baobab', 'Banque de l\'Équateur', 'Banque du Fleuve', 'Banque Lagune']);
    expect(searchInstitutions(l, '  ')).toEqual([]);
    expect(DEMO_BANK.id).toBe('bank_demo');
  });
  it('finds an already linked institution', () => {
    const list = [acc('a', 'momo', 1, 'Kola Money', 'kola_money')];
    expect(linkedAccount('kola_money', list)?.id).toBe('a');
    expect(linkedAccount('savane_pay', list)).toBeNull();
  });
});

describe('O15 link flow', () => {
  const consent: Consent = { institution: 'kola_money', institution_name: 'Kola Money', scopes: ['balances', 'transactions'], history_days: 365, simulated: true };
  const go = (s: LinkState, ...ev: Parameters<typeof linkReducer>[1][]) => ev.reduce(linkReducer, s);

  it('start → consent → linking → done', () => {
    const s = go({ step: 'starting' }, { type: 'started', linkId: 'L', consent }, { type: 'approve' },
      { type: 'completed', accounts: [], newCount: 120 });
    expect(s).toEqual({ step: 'done', accounts: [], newCount: 120 });
  });
  it('decline from the consent', () => {
    expect(go({ step: 'starting' }, { type: 'started', linkId: 'L', consent }, { type: 'declined' })).toEqual({ step: 'declined' });
  });
  it('offline while linking → retry asks the consent again on the same link', () => {
    const f = go({ step: 'starting' }, { type: 'started', linkId: 'L', consent }, { type: 'approve' }, { type: 'error', error: new NetworkError('x') });
    expect(f).toMatchObject({ step: 'failed', reason: 'offline', at: 'complete', linkId: 'L' });
    expect(linkReducer(f, { type: 'retry' })).toEqual({ step: 'consent', linkId: 'L', consent });
  });
  it('server refusal → retry starts a new link', () => {
    const f = go({ step: 'starting' }, { type: 'error', error: new ApiError('REJECTED', 'link.too_many', 422) });
    expect(f).toEqual({ step: 'failed', reason: 'too_many', at: 'start' });
    expect(linkReducer(f, { type: 'retry' })).toEqual({ step: 'starting' });
  });
  it('ignores events that do not fit the step', () => {
    expect(linkReducer({ step: 'starting' }, { type: 'approve' })).toEqual({ step: 'starting' });
    expect(linkReducer({ step: 'declined' }, { type: 'error', error: new Error('x') })).toEqual({ step: 'declined' });
  });
  it('maps errors to reasons', () => {
    expect(failReason(new NetworkError('x'))).toBe('offline');
    expect(failReason(new ApiError('CONFLICT', 'link.not_pending', 409))).toBe('not_pending');
    expect(failReason(new ApiError('INVALID', 'generic', 0))).toBe('offline');
    expect(failReason(new Error('x'))).toBe('generic');
  });
});
