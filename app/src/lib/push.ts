/**
 * Push (design N, B8.6) — pure part: the server sends FCM **data** messages
 * (`{type, channel, alert_id, args, sent_at}`, API.md §3); the app builds the
 * notification text locally from the N copy keys in the app language
 * (FR / EN), so nothing readable crosses Expo / Google. Also: where a tap or
 * an action opens (§4 "Tap →", §5), and the §3 length limits.
 */
import { STRINGS, translate, type StringKey } from '../i18n';
import { formatMoney, type Lang, type Money } from './format';
import { categoryName } from './home';
import { monthName } from './spending';

export type PushType =
  | 'confirm' | 'reminder' | 'alerted' | 'legit' | 'fraud'
  | 'budget80' | 'budget100' | 'conc' | 'learning' | 'cancel';
export type Channel = 'security' | 'budgets' | 'markets';
export type PushArgs = {
  op_type?: string; operator?: string; payee_short?: string; time?: string; bank?: string;
  category?: string; asset?: string; share?: number; threshold?: number; pct?: number;
  month?: string; last_day?: string; amount?: Money; left?: Money; budgeted?: Money;
};
export type PushData = {
  type: PushType; channel: Channel; alert_id?: string; silent?: boolean; title_key?: string;
  args?: PushArgs; sent_at?: string;
};

/** Android channels (§2): id, importance, default S7 switch. Names come from `N.channel.*`. */
export const CHANNELS: { id: Channel; importance: 'high' | 'default'; byDefault: boolean }[] = [
  { id: 'security', importance: 'high', byDefault: true },
  { id: 'budgets', importance: 'default', byDefault: true },
  { id: 'markets', importance: 'default', byDefault: false },
];
/** Action categories (§4 "Actions"): Oui / Non on 1-2, "Appeler ma banque" on 3 and 4b. */
export const CATEGORY = { answer: 'gp-answer', call: 'gp-call' } as const;
export const ACTION = { yes: 'yes', no: 'no', call: 'call' } as const;
export const ACCENT = '#FF7A2F';
export const LIMITS = { title: 40, text: 90, action: 16 } as const;

export type Rendered = {
  identifier: string;      // alert id → reminder / bank alerted / decision replace (same id)
  channelId: Channel;
  title: string;
  body: string;
  categoryId?: string;
  silent: boolean;
  data: PushData;
};

const T = (lang: Lang, key: string, p?: Record<string, string | number>) => translate(lang, key as StringKey, p);
const has = (lang: Lang, key: string) => key in STRINGS[lang];

/** "Transfert" / "Virement" … from the op group (falls back to the raw word, never a key). */
export function opLabel(op: string | undefined, lang: Lang): string {
  if (!op) return T(lang, 'N.op.default');
  return has(lang, `op.${op}`) ? T(lang, `op.${op}`) : T(lang, 'N.op.default');
}

/** "30 nov." / "Nov 30" from YYYY-MM-DD (budgets: last day of the month). */
export function shortDay(iso: string | undefined, lang: Lang): string {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d);
}

function ym(s: string | undefined): { y: number; mo: number } | null {
  const m = s?.match(/^(\d{4})-(\d{2})/);
  return m ? { y: +m[1], mo: +m[2] } : null;
}

/** Notification built from a data message (null: nothing to post — unknown type, cancel). */
export function renderPush(d: PushData, lang: Lang): Rendered | null {
  if (!d || !d.type || d.type === 'cancel') return null;
  const a = d.args ?? {};
  const op = opLabel(a.op_type, lang);
  const payee = a.payee_short ?? T(lang, 'N.payee.default');
  const operator = a.operator ?? '';
  const time = a.time ?? '';
  const amount = a.amount ? formatMoney(a.amount, lang) : null;
  const tx = (base: string) => {
    // amount visible (S7 "Montants visibles", server decides): the ".amount" variant
    const key = amount && has(lang, `${base}.amount`) ? `${base}.amount` : base;
    return T(lang, key, { op_type: op, operator, payee, time, amount: amount ?? '', bank: a.bank ?? T(lang, 'N.bank.default') })
      .replace(/\s{2,}/g, ' ');
  };
  const id = d.alert_id ?? `${d.type}-${d.sent_at ?? ''}`;
  const base = { identifier: id, channelId: d.channel, silent: !!d.silent, data: d };
  const cat = categoryName(a.category, lang) ?? T(lang, 'category.uncategorised');
  const month = ym(a.month);
  switch (d.type) {
    case 'confirm':
      return { ...base, title: T(lang, 'N.confirm.title'), body: tx('N.confirm.text'), categoryId: CATEGORY.answer };
    case 'reminder':
      return { ...base, title: T(lang, 'N.reminder.title'), body: tx('N.reminder.text'), categoryId: CATEGORY.answer };
    case 'alerted':
      return { ...base, title: T(lang, 'N.alerted.title'), body: tx('N.alerted.text'), categoryId: CATEGORY.call };
    case 'legit':
      return {
        ...base, title: T(lang, 'N.legit.title'),
        body: T(lang, 'N.legit.text', { bank: a.bank ?? T(lang, 'N.bank.default'), op_type_lower: op.toLocaleLowerCase(lang), time }),
      };
    case 'fraud':
      return { ...base, title: T(lang, 'N.fraud.title'), body: T(lang, 'N.fraud.text', { bank: a.bank ?? T(lang, 'N.bank.default') }), categoryId: CATEGORY.call };
    case 'budget80':
      return {
        ...base, title: T(lang, 'N.budget80.title', { category: cat }),
        body: a.left
          ? T(lang, 'N.budget80.amount', { left: formatMoney(a.left, lang), last_day: shortDay(a.last_day, lang) })
          : T(lang, 'N.budget80.text', { last_day: shortDay(a.last_day, lang) }),
      };
    case 'budget100': {
      const mn = month ? monthName(month, lang) : '';
      return {
        ...base, title: T(lang, 'N.budget100.title', { category: cat }),
        body: a.budgeted
          ? T(lang, 'N.budget100.amount', { budgeted: formatMoney(a.budgeted, lang), month: mn })
          : T(lang, 'N.budget100.text', { month: mn }),
      };
    }
    case 'conc':
      return {
        ...base, title: T(lang, 'N.conc.title', { asset: a.asset ?? '', share: Math.round(Number(a.share ?? 0)) }),
        body: T(lang, 'N.conc.text', { threshold: Math.round(Number(a.threshold ?? 0)) }),
      };
    case 'learning':
      return { ...base, silent: true, title: T(lang, 'N.learning.title'), body: T(lang, 'N.learning.text') };
    default:
      return null;
  }
}

export type PushTarget =
  | { path: '/alert/[id]'; params: { id: string; answer?: 'me' | 'not_me'; call?: '1' } }
  | { path: '/spending'; params: { section: 'budgets' } }
  | { path: '/placements'; params: { section: 'risk' } }
  | { path: '/home'; params: Record<string, never> }
  | { path: '/alerts'; params: Record<string, never> };

/** Where a tap / an action opens (§4 "Tap →", §5): Oui / Non open B13 with the answer
 *  pre-selected (nothing is sent from the notification); "Appeler ma banque" opens B14,
 *  which dials when the bank has a phone. */
export function pushTarget(d: PushData | null | undefined, action?: string | null): PushTarget {
  if (!d?.type) return { path: '/alerts', params: {} };
  const id = d.alert_id;
  switch (d.type) {
    case 'confirm':
    case 'reminder':
      if (!id) return { path: '/alerts', params: {} };
      if (action === ACTION.yes) return { path: '/alert/[id]', params: { id, answer: 'me' } };
      if (action === ACTION.no) return { path: '/alert/[id]', params: { id, answer: 'not_me' } };
      return { path: '/alert/[id]', params: { id } };
    case 'alerted':
    case 'legit':
    case 'fraud':
      if (!id) return { path: '/alerts', params: {} };
      return { path: '/alert/[id]', params: action === ACTION.call ? { id, call: '1' } : { id } };
    case 'budget80':
    case 'budget100':
      return { path: '/spending', params: { section: 'budgets' } };
    case 'conc':
      return { path: '/placements', params: { section: 'risk' } };
    case 'learning':
      return { path: '/home', params: {} };
    default:
      return { path: '/alerts', params: {} };
  }
}

/** Parses the raw FCM data (strings or objects, depending on how it arrives). */
export function parsePushData(raw: unknown): PushData | null {
  let v: unknown = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  // Expo wraps the message data as a JSON string under `body` (FCM data) on Android
  if (typeof o.body === 'string' && !o.type) return parsePushData(o.body);
  if (typeof o.dataString === 'string' && !o.type) return parsePushData(o.dataString);
  if (typeof o.type !== 'string' || typeof o.channel !== 'string') return null;
  const args = typeof o.args === 'string' ? (() => { try { return JSON.parse(o.args as string); } catch { return {}; } })() : o.args;
  return { ...(o as unknown as PushData), args: (args ?? {}) as PushArgs };
}

/** §3 limits check for a rendered card (titles ≤ 40, text ≤ 90). */
export const withinLimits = (r: Pick<Rendered, 'title' | 'body'>) =>
  r.title.length <= LIMITS.title && r.body.length <= LIMITS.text;
