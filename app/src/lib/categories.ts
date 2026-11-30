/**
 * Categories and rules (B22, API.md §2.3 / §2.5), pure and tested:
 * the tree (12 defaults + their sub-categories + the user's own), names,
 * the rule sentence, accent-folded matching identical to the server's
 * `core.norm_text` / `core.rule_matches`, and "similar operations".
 */
import categories from '../data/categories.json';
import type { Lang } from './format';

export type DefaultCat = { id: string; parent: string | null; fr: string; en: string; icon: string };
export const DEFAULTS = categories as DefaultCat[];
const DEF = new Map(DEFAULTS.map((c) => [c.id, c]));
export const ROOT_IDS = DEFAULTS.filter((c) => !c.parent).map((c) => c.id);

/** C21 palette keys (design `component.badge.category.items`) by default root id. */
export const BADGE_BY_ROOT: Record<string, string> = {
  groceries: 'Courses', transport: 'Transport', restaurant: 'Restaurant', housing: 'Logement', bills: 'Factures',
  health: 'Santé', education: 'Éducation', leisure: 'Loisirs', income: 'Revenus', savings: 'Épargne',
  transfers: 'Transferts', other: 'Autres',
};
export const BADGE_KEYS = Object.values(BADGE_BY_ROOT);

/** A user category (core.user_categories): `parent_id` null = top level (app-side, see CHAIN_LOG B7.2). */
export type UserCat = { id: string; parent_id: string | null; name: string; badge: string | null; hidden: number };

export type Rule = {
  id: string; field: 'remittance' | 'cp_key'; type: 'contains' | 'equals'; pattern: string;
  category_id: string; source: 'user' | 'ai' | 'keyword'; pending?: number;
};

export type Node = { id: string; parent: string | null; name: string; badge: string; isUser: boolean };

export class Tree {
  private user = new Map<string, UserCat>();
  constructor(private lang: Lang, users: UserCat[] = []) {
    for (const u of users) if (!u.hidden) this.user.set(u.id, u);
  }

  has(id: string | null | undefined): boolean {
    return !!id && (DEF.has(id) || this.user.has(id));
  }

  node(id: string): Node | null {
    const d = DEF.get(id);
    if (d) return { id, parent: d.parent, name: d[this.lang], badge: BADGE_BY_ROOT[this.root(id) ?? 'other'] ?? 'Autres', isUser: false };
    const u = this.user.get(id);
    if (!u) return null;
    const r = this.root(id);
    const badge = r && DEF.has(r) ? BADGE_BY_ROOT[r] ?? 'Autres' : (r && this.user.get(r)?.badge) || 'Autres';
    return { id, parent: u.parent_id, name: u.name, badge, isUser: true };
  }

  name(id: string | null | undefined): string | null {
    return id ? this.node(id)?.name ?? null : null;
  }

  /** Top-level id (itself for a root). */
  root(id: string | null | undefined): string | null {
    let cur = id ?? null;
    for (let i = 0; cur && i < 4; i++) {
      const p = DEF.get(cur)?.parent ?? this.user.get(cur)?.parent_id ?? null;
      if (!p) return DEF.has(cur) || this.user.has(cur) ? cur : null;
      cur = p;
    }
    return cur;
  }

  badge(id: string | null | undefined): string {
    return (id && this.node(id)?.badge) || 'Autres';
  }

  /** B22 §2 order: defaults in C21 order, user top-level categories after "Transferts", "Autres" last. */
  roots(): Node[] {
    const defs = ROOT_IDS.filter((r) => r !== 'other').map((r) => this.node(r)!);
    const users = [...this.user.values()].filter((u) => !u.parent_id).sort((a, b) => a.name.localeCompare(b.name, this.lang))
      .map((u) => this.node(u.id)!);
    return [...defs, ...users, this.node('other')!];
  }

  children(id: string): Node[] {
    const defs = DEFAULTS.filter((c) => c.parent === id).map((c) => this.node(c.id)!);
    const users = [...this.user.values()].filter((u) => u.parent_id === id).sort((a, b) => a.name.localeCompare(b.name, this.lang))
      .map((u) => this.node(u.id)!);
    return [...defs, ...users];
  }

  /** The id and every descendant (filters and counts include sub-categories). */
  family(id: string): string[] {
    const out = [id];
    for (const c of this.children(id)) out.push(...this.family(c.id));
    return out;
  }
}

// ── matching (same as the server) ───────────────────────────────────────────
const FROM = 'ÀÂÄÁÃÉÈÊËÍÎÏÓÔÖÕÚÙÛÜÇÑàâäáãéèêëíîïóôöõúùûüçñ';
const TO = 'AAAAAEEEEIIIOOOOUUUUCNaaaaaeeeeiiioooouuuucn';
const FOLD = new Map([...FROM].map((ch, i) => [ch, TO[i]]));

/** `core.norm_text`: translate accents, then lower case. */
export function normText(t: string | null | undefined): string {
  let s = '';
  for (const ch of t ?? '') s += FOLD.get(ch) ?? ch;
  return s.toLowerCase();
}

type TxLike = { id: string; label: string | null; cp_name: string | null; category_id?: string | null };

/** Text a `remittance` rule reads: `norm_text(remittance_info || ' ' || cp_name)`. */
export const ruleText = (tx: TxLike) => normText(`${tx.label ?? ''} ${tx.cp_name ?? ''}`);

export function ruleMatches(r: Pick<Rule, 'field' | 'type' | 'pattern'>, tx: TxLike): boolean {
  const pat = normText(r.pattern).trim();
  if (!pat) return false;
  const text = r.field === 'cp_key' ? normText(tx.cp_name).trim() : ruleText(tx);
  return r.type === 'equals' ? text === pat : text.includes(pat);
}

/** The best user rule for a row (user rules only, longest pattern first, then id). */
export function pickRule(rules: Rule[], tx: TxLike): Rule | null {
  const hits = rules.filter((r) => r.source !== 'keyword' && ruleMatches(r, tx));
  hits.sort((a, b) => b.pattern.length - a.pattern.length || a.id.localeCompare(b.id));
  return hits[0] ?? null;
}

/** "Same label" (B22 §5): the payee, else the label, trimmed, case and accents folded. */
export function similarKey(tx: TxLike): string {
  return normText(tx.cp_name || tx.label).replace(/\s+/g, ' ').trim();
}

/** Label shown in the sheet and stored as the rule pattern, in capitals "as on the statement". */
export function displayLabel(tx: TxLike): string {
  return (tx.cp_name || tx.label || '').replace(/\s+/g, ' ').trim().toUpperCase();
}

/** Rule proposed when "créer une règle" is checked (`preview_rule` contract, computed locally). */
export function proposeRule(tx: TxLike, categoryId: string): Pick<Rule, 'field' | 'type' | 'pattern' | 'category_id'> {
  return { field: 'remittance', type: 'contains', pattern: displayLabel(tx), category_id: categoryId };
}

/** Sentence parts (B22 §4): the category name is rendered SemiBold by the caller. */
export function ruleSentence(lang: Lang, pattern: string): { before: string; after: string } {
  return lang === 'fr'
    ? { before: `Quand le libellé contient « ${pattern} », classer dans `, after: '' }
    : { before: `When the label contains “${pattern}”, file under `, after: '' };
}

// ── user categories known app-wide (rows, Home, filters read names through it) ──
let USERS: UserCat[] = [];
const userSubs = new Set<() => void>();
export function setUserCats(list: UserCat[]): void {
  USERS = list;
  userSubs.forEach((f) => f());
}
export const getUserCats = () => USERS;
export function subscribeUserCats(f: () => void): () => void {
  userSubs.add(f);
  return () => { userSubs.delete(f); };
}
