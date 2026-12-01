/**
 * S3 Accounts view model (pure, tested): account groups and total (A1),
 * the bundled B21 institution lists (O15a), and the link-flow state machine
 * (start → consent → linking → done / failed / declined).
 */
import type { Home } from './api';
import { ApiError, NetworkError } from './sync';
import { fold } from './countries';
import data from '../data/institutions.json';
import countries from '../data/countries.json';

export type Account = Home['accounts'][number];

// ── A1 groups ───────────────────────────────────────────────────────────────
/** Group order on the Comptes tab: everyday money first. */
export const KIND_ORDER = ['bank', 'momo', 'card', 'broker'] as const;
export type AccountGroup = { kind: string; accounts: Account[]; totalRef: number };

export function groupAccounts(list: Account[]): AccountGroup[] {
  const by = new Map<string, Account[]>();
  for (const a of list) {
    const k = (KIND_ORDER as readonly string[]).includes(a.kind) ? a.kind : 'bank';
    by.set(k, [...(by.get(k) ?? []), a]);
  }
  return KIND_ORDER.filter((k) => by.has(k)).map((kind) => {
    // inside a group: largest balance first (what the user checks most), ties by name
    const accounts = [...by.get(kind)!].sort((a, b) => b.balance_ref - a.balance_ref || a.display_name.localeCompare(b.display_name));
    return { kind, accounts, totalRef: accounts.reduce((s, a) => s + a.balance_ref, 0) };
  });
}

/** Hero of the tab: sum of account balances in the reference currency (not net worth). */
export function accountsTotal(list: Account[]): number {
  return list.reduce((s, a) => s + a.balance_ref, 0);
}

/** Second line of an account row: institution name for named accounts ("Compte courant · Banque Baobab"). */
export function institutionName(id: string | null | undefined): string | null {
  if (!id) return null;
  return ALL.find((x) => x.id === id)?.name ?? null;
}

// ── B21 institutions ────────────────────────────────────────────────────────
export type Institution = { id: string; name: string; kind: 'mobile_money' | 'bank' };
const OPS: Institution[] = data.operators.map((o) => ({ ...o, kind: 'mobile_money' as const }));
const BANKS: Institution[] = data.banks.map((b) => ({ id: b.id, name: b.name, kind: 'bank' as const }));
export const DEMO_BANK: Institution = { ...data.demoBank, kind: 'bank' };
const ALL = [...OPS, ...BANKS, DEMO_BANK];

export type InstitutionLists = { mobileMoney: Institution[]; banks: Institution[] };

/**
 * O15a lists for a country, in bundled order (most used first). A country with
 * no fictitious institution of its own (diaspora, other African countries) sees
 * every operator and bank: the user may hold accounts back home.
 */
export function institutionsFor(iso2: string | null | undefined): InstitutionLists {
  const profile = (countries as { iso2: string; profile: string }[]).find((c) => c.iso2 === iso2)?.profile ?? 'DIASPORA';
  const opIds = (data.operatorsByProfile as Record<string, string[]>)[profile] ?? [];
  const mobileMoney = opIds.map((id) => OPS.find((o) => o.id === id)!).filter(Boolean);
  const banks = BANKS.filter((b) => data.banks.find((x) => x.id === b.id)?.country === iso2);
  if (!mobileMoney.length && !banks.length) return { mobileMoney: OPS, banks: BANKS };
  return { mobileMoney, banks };
}

/** Search pill only above 8 institutions (B21 §3). */
export const SEARCH_ABOVE = 8;
export function institutionCount(l: InstitutionLists): number {
  return l.mobileMoney.length + l.banks.length + 1; // + "Autre banque"
}

/** Accent-insensitive name filter; results alphabetical (B21 §3). */
export function searchInstitutions(l: InstitutionLists, q: string, lang: 'fr' | 'en' = 'fr'): Institution[] {
  const f = fold(q.trim());
  if (!f) return [];
  return [...l.mobileMoney, ...l.banks].filter((x) => fold(x.name).includes(f))
    .sort((a, b) => a.name.localeCompare(b.name, lang));
}

/** Already linked (B21 §5): the first account of that institution. */
export function linkedAccount(institution: string, accounts: Account[]): Account | null {
  return accounts.find((a) => a.institution === institution) ?? null;
}

// ── O15 link flow ───────────────────────────────────────────────────────────
export type Consent = { institution: string; institution_name: string; scopes: string[]; history_days: number; simulated: boolean };
export type LinkedAccount = { id: string; kind: string; display_name: string; institution: string; currency: string; balance: { m: number; c: string } | null };

export type FailReason = 'offline' | 'too_many' | 'not_pending' | 'generic';
export type LinkState =
  | { step: 'starting' }
  | { step: 'consent'; linkId: string; consent: Consent }
  | { step: 'linking'; linkId: string; consent: Consent }
  | { step: 'done'; accounts: LinkedAccount[]; newCount: number }
  | { step: 'declined' }
  | { step: 'failed'; reason: FailReason; at: 'start' | 'complete'; linkId?: string; consent?: Consent };

export type LinkEvent =
  | { type: 'started'; linkId: string; consent: Consent }
  | { type: 'approve' }
  | { type: 'completed'; accounts: LinkedAccount[]; newCount: number }
  | { type: 'declined' }
  | { type: 'error'; error: unknown }
  | { type: 'retry' };

export function failReason(e: unknown): FailReason {
  if (e instanceof NetworkError) return 'offline';
  if (e instanceof ApiError) {
    if (e.messageKey === 'link.too_many') return 'too_many';
    if (e.messageKey === 'link.not_pending') return 'not_pending';
    if (e.status === 0) return 'offline';
  }
  return 'generic';
}

/**
 * Pure reducer. A failure after consent keeps the link id: "Réessayer" goes
 * back to the consent (re-consent) when the link may still be pending, and
 * restarts from scratch otherwise (link revoked or never created).
 */
export function linkReducer(s: LinkState, e: LinkEvent): LinkState {
  switch (e.type) {
    case 'started':
      return s.step === 'starting' ? { step: 'consent', linkId: e.linkId, consent: e.consent } : s;
    case 'approve':
      return s.step === 'consent' ? { step: 'linking', linkId: s.linkId, consent: s.consent } : s;
    case 'completed':
      return s.step === 'linking' ? { step: 'done', accounts: e.accounts, newCount: e.newCount } : s;
    case 'declined':
      return s.step === 'consent' ? { step: 'declined' } : s;
    case 'error': {
      const reason = failReason(e.error);
      if (s.step === 'starting') return { step: 'failed', reason, at: 'start' };
      if (s.step === 'linking' || s.step === 'consent') return { step: 'failed', reason, at: 'complete', linkId: s.linkId, consent: s.consent };
      return s;
    }
    case 'retry':
      if (s.step !== 'failed') return s;
      // network failure while linking: the server may not have seen the answer → ask again on the same link
      if (s.at === 'complete' && s.reason === 'offline' && s.linkId && s.consent) return { step: 'consent', linkId: s.linkId, consent: s.consent };
      return { step: 'starting' };
  }
}
