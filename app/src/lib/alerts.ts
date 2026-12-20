/**
 * S6 alerts centre logic (B8.5): list order and emphasis (L1, B4 §3), where an
 * alert opens (S6 §1), the B4 action line, C15 band, compact-row outcome
 * (B4 §5), reason sentences (X §1: long / short, `.mild` under ×2,
 * UNUSUAL_COMBINATION fallback), B15 rows (≤ 3 by weight, "Compte beaucoup"
 * from 35 % of the weights), B15 device lines, B14 timeline steps (C22) and
 * the history month groups. Pure: the screens translate the keys.
 */
import type { Money } from './format';

export type AlertKind = 'anomaly' | 'fraud' | 'budget' | 'concentration' | 'learning_done';
export type Reason = { code: string; params?: Record<string, unknown>; weight?: number; s?: number };
export type AlertTx = {
  id: string; amount: Money; cp_name: string | null; booking_ts: string; category_id?: string | null; op_type?: string | null;
  account?: { id: string; kind: string; display_name: string; institution: string } | null;
};
export type AlertItem = {
  id: string; kind: AlertKind; band: 'ask' | 'bank' | 'info' | null; score: number | null; status: string;
  reasons: Reason[]; tx: AlertTx | null; created_at: string; answered_at: string | null; user_answer?: 'me' | 'not_me' | null;
  decision: { value: string; at: string } | null; row_version?: number;
};
export type AlertDetail = AlertItem & {
  bank?: { id: string; name: string; phone: string | null } | null;
  answered?: { answer: 'me' | 'not_me'; at: string; device_id: string | null } | null;
  score_breakdown?: { learning?: boolean; reasons: Reason[]; bumps: { code: string; value: number }[] } | null;
  timeline: { status: string; at: string }[];
};

/** C15 bands. */
export type Band = 'normal' | 'confirm' | 'notified';
export const OPEN_STATUSES = ['open', 'awaiting_user', 'escalated', 'in_review'];
export const isOpen = (a: Pick<AlertItem, 'status'>) => OPEN_STATUSES.includes(a.status);
export const isScored = (a: Pick<AlertItem, 'kind'>) => a.kind === 'anomaly' || a.kind === 'fraud';

/** C15 band of an alert; a bank decision "legit" (B14 §4) or "Oui, c'est moi" cross-fades to Normal (B4 §6). */
export function bandOf(a: Pick<AlertItem, 'band' | 'score' | 'status'>): Band {
  if (a.status === 'decided_legit' || a.status === 'confirmed_by_user') return 'normal';
  if (a.band === 'bank' || a.status === 'escalated' || a.status === 'in_review' || a.status === 'decided_fraud') return 'notified';
  if (a.band === 'ask') return 'confirm';
  const s = a.score ?? 0;
  return s > 70 ? 'notified' : s >= 40 ? 'confirm' : 'normal';
}

/** Which screen an alert opens (S6 §1 / B4 §1). */
export type Target = { kind: 'confirm' | 'notified'; id: string } | { kind: 'budget'; id: string } | { kind: 'concentration'; id: string } | { kind: 'none'; id: string };
export function targetOf(a: Pick<AlertItem, 'id' | 'kind' | 'band' | 'score' | 'status'>): Target {
  if (a.kind === 'budget') return { kind: 'budget', id: a.id };
  if (a.kind === 'concentration') return { kind: 'concentration', id: a.id };
  if (!isScored(a)) return { kind: 'none', id: a.id };
  return { kind: a.status === 'awaiting_user' && bandOf(a) === 'confirm' ? 'confirm' : 'notified', id: a.id };
}

/** B4 action line key. */
export function actionKey(a: AlertItem): 'B4.action.confirm' | 'B4.action.notified' | 'B4.action.budget' | 'B4.action.concentration' | null {
  const t = targetOf(a).kind;
  return t === 'confirm' ? 'B4.action.confirm' : t === 'notified' ? 'B4.action.notified'
    : t === 'budget' ? 'B4.action.budget' : t === 'concentration' ? 'B4.action.concentration' : null;
}

/** L1 order (S6 §2): > 70 first, then 40-70, then budget / concentration; newest first inside each.
 * Only the newest > 70 open alert is highlighted. */
export function orderOpen(items: AlertItem[]): { item: AlertItem; highlight: boolean }[] {
  const rank = (a: AlertItem) => (isScored(a) ? (bandOf(a) === 'notified' ? 0 : 1) : 2);
  const open = items.filter((a) => isOpen(a) && a.kind !== 'learning_done')
    .sort((a, b) => rank(a) - rank(b) || b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  const top = open.find((a) => rank(a) === 0)?.id;
  return open.map((item) => ({ item, highlight: item.id === top }));
}

/** Header icon / Home strip entry: 1 open alert → that alert, ≥ 2 → L1 (S6 §1). */
export function headerEntry(open: AlertItem[]): Target | { kind: 'list' } | null {
  const o = orderOpen(open);
  if (o.length === 0) return null;
  return o.length === 1 ? targetOf(o[0].item) : { kind: 'list' };
}

/** B4 §5 compact subtitle outcome. */
export function outcomeKey(a: AlertItem): 'B4.outcome.you' | 'B4.outcome.legit' | 'B4.outcome.fraud' | 'B4.outcome.open' | 'B4.outcome.closed' {
  if (a.status === 'confirmed_by_user') return 'B4.outcome.you';
  if (a.status === 'decided_legit') return 'B4.outcome.legit';
  if (a.status === 'decided_fraud') return 'B4.outcome.fraud';
  return isOpen(a) ? 'B4.outcome.open' : 'B4.outcome.closed';
}

// ── reasons (X §1) ──────────────────────────────────────────────────────────
export const REASON_ICON: Record<string, string> = {
  AMOUNT_VS_PAYEE: 'chart-no-axes-column-increasing', AMOUNT_VS_CATEGORY: 'chart-no-axes-column-increasing',
  NEW_PAYEE: 'user-plus', UNUSUAL_HOUR: 'moon', VELOCITY: 'repeat', DAILY_OUTFLOW: 'repeat',
  UNUSUAL_COMBINATION: 'shuffle', R1: 'smartphone', R2: 'key-round', R3: 'arrow-left-right', R4: 'users',
  R5: 'trending-up', R6: 'moon', amount_large: 'chart-no-axes-column-increasing',
};
const RATIO_CODES = new Set(['AMOUNT_VS_PAYEE', 'AMOUNT_VS_CATEGORY', 'DAILY_OUTFLOW']);
const KNOWN = new Set(['AMOUNT_VS_PAYEE', 'AMOUNT_VS_CATEGORY', 'NEW_PAYEE', 'UNUSUAL_HOUR', 'VELOCITY', 'DAILY_OUTFLOW',
  'UNUSUAL_COMBINATION', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6']);
const FEATURES = new Set(['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10']);

/** A string key + params, translated by the screen (`t(key, params)`); `category` is a category id to name. */
export type Phrase = { key: string; params: Record<string, string | number>; category?: string | null; f1?: string; f2?: string };

const num = (v: unknown) => (typeof v === 'number' ? v : Number(v));

/** Long (B13, B15, B4 full) or short (B4 compact, history) sentence of a reason. */
export function reasonPhrase(r: Reason, mode: 'long' | 'short'): Phrase | null {
  const p = r.params ?? {};
  if (!KNOWN.has(r.code)) return null;
  if (mode === 'short') return { key: `reason.${r.code}.short`, params: {} };
  const x = num(p.x);
  if (RATIO_CODES.has(r.code)) {
    if (!(x >= 2)) return { key: `reason.${r.code}.mild`, params: {}, category: (p.category as string) ?? null };
    return { key: `reason.${r.code}`, params: { x: Math.round(x) }, category: (p.category as string) ?? null };
  }
  if (r.code === 'UNUSUAL_COMBINATION') {
    const f1 = String(p.f1 ?? ''), f2 = String(p.f2 ?? '');
    const same = (f1 === 'f1' || f1 === 'f2') && (f2 === 'f1' || f2 === 'f2');
    if (!FEATURES.has(f1) || !FEATURES.has(f2) || f1 === f2 || same) return { key: 'reason.UNUSUAL_COMBINATION.short', params: {} };
    return { key: 'reason.UNUSUAL_COMBINATION', params: {}, f1, f2 };
  }
  if (r.code === 'UNUSUAL_HOUR') return { key: 'reason.UNUSUAL_HOUR', params: { time: String(p.time ?? p.hour ?? '') } };
  if (r.code === 'VELOCITY') return { key: 'reason.VELOCITY', params: { n: String(p.n ?? '') } };
  return { key: `reason.${r.code}`, params: {} };
}

/** Budget / concentration "reason" (N budget80/100 title, C8 concentration banner copy). */
export function infoPhrase(a: AlertItem): Phrase | null {
  const r = a.reasons[0];
  if (!r) return null;
  const p = r.params ?? {};
  if (a.kind === 'budget') {
    const pct = num(p.pct);
    return { key: pct >= 100 ? 'alert.budget100' : 'alert.budget80', params: {}, category: (p.category as string) ?? null };
  }
  if (a.kind === 'concentration') return { key: 'alert.concentration', params: { asset: String(p.asset ?? ''), threshold: String(p.threshold ?? '') } };
  return null;
}

/** The first displayable reason of an alert (B4: "the first of reasons[]"). */
export function headline(a: AlertItem, mode: 'long' | 'short'): Phrase | null {
  if (!isScored(a)) return infoPhrase(a);
  for (const r of a.reasons) {
    const ph = reasonPhrase(r, mode);
    if (ph) return ph;
  }
  return null;
}

/** B13 reasons: at most 3, in the server order (weight desc), each with its icon. */
export function topReasons(rs: Reason[], max = 3): { icon: string; phrase: Phrase }[] {
  const out: { icon: string; phrase: Phrase }[] = [];
  for (const r of [...rs].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))) {
    const ph = reasonPhrase(r, 'long');
    if (ph) out.push({ icon: REASON_ICON[r.code] ?? 'circle-alert', phrase: ph });
    if (out.length >= max) break;
  }
  return out;
}

export const HIGH_SHARE = 0.35;
/** B15 rows: ≤ 3 by weight. Weights are score points (0-100, server); "Compte beaucoup" when a
 * reason weighs ≥ 35 % of the score (B15 §2); without a score, ≥ 35 % of the summed weights. */
export function whyRows(rs: Reason[], bumps: { code: string; value: number }[] = [], score: number | null = null, max = 3): { icon: string; phrase: Phrase; high: boolean }[] {
  const list = rs.filter((r) => reasonPhrase(r, 'long'));
  const big = bumps.find((b) => b.code === 'amount_large');
  const withBump: Reason[] = big ? [...list, { code: 'amount_large', weight: Math.round(100 * big.value) }] : list;
  const total = score && score > 0 ? score : withBump.reduce((s, r) => s + Math.max(0, r.weight ?? 0), 0);
  return withBump.sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)).slice(0, max).map((r) => ({
    icon: REASON_ICON[r.code] ?? 'circle-alert',
    phrase: r.code === 'amount_large' ? { key: 'B15.amountLarge', params: {} } : reasonPhrase(r, 'long')!,
    high: total > 0 ? (r.weight ?? 0) / total >= HIGH_SHARE : false,
  }));
}

/** B15 "Votre appareil" lines (max 2, in this order). */
export function deviceLines(bumps: { code: string }[] = []): { icon: string; key: 'B15.newDevice' | 'B15.notLocked' | 'B15.weakFace' }[] {
  const has = (c: string) => bumps.some((b) => b.code === c);
  const out: { icon: string; key: 'B15.newDevice' | 'B15.notLocked' | 'B15.weakFace' }[] = [];
  if (has('new_device')) out.push({ icon: 'smartphone', key: 'B15.newDevice' });
  if (has('no_lock')) out.push({ icon: 'lock-open', key: 'B15.notLocked' });
  if (has('weak_biometric')) out.push({ icon: 'scan-face', key: 'B15.weakFace' });
  return out.slice(0, 2);
}

/** G8 marker position 0-1 and zone. */
export function gauge(score: number | null, band: Band): { at: number; zone: 0 | 1 | 2 } {
  const s = Math.max(0, Math.min(100, score ?? (band === 'notified' ? 85 : band === 'confirm' ? 55 : 20)));
  return { at: s / 100, zone: band === 'notified' ? 2 : band === 'confirm' ? 1 : 0 };
}

// ── B14 timeline (C22) ──────────────────────────────────────────────────────
export type Step = { key: string; state: 'done' | 'current' | 'todo' | 'legit' | 'fraud'; at: string | null; detail?: string };
export function bankSteps(a: AlertDetail): Step[] {
  const at = (s: string) => a.timeline.find((x) => x.status === s)?.at ?? null;
  const sent = at('escalated') ?? at('notified') ?? a.created_at;
  const decided = a.status === 'decided_legit' ? 'legit' : a.status === 'decided_fraud' ? 'fraud' : null;
  const decAt = decided ? at(`decided_${decided}`) ?? a.decision?.at ?? null : null;
  const steps: Step[] = [
    { key: 'B14.step1', state: 'done', at: sent },
    decided ? { key: 'B14.step2done', state: 'done', at: decAt } : { key: 'B14.step2', state: 'current', at: null, detail: a.bank?.phone ? 'B14.step2detail' : 'B14.step2detailNoPhone' },
    decided ? { key: decided === 'legit' ? 'B14.legit' : 'B14.fraud', state: decided, at: decAt, detail: decided === 'legit' ? 'B14.legitText' : 'B14.fraudText' }
      : { key: 'B14.step3', state: 'todo', at: null },
  ];
  return steps;
}

// ── history (S6 §3) ─────────────────────────────────────────────────────────
/** Month groups, newest first, last 12 months only. */
export function monthGroups(items: AlertItem[], now: Date, monthKey: (d: Date) => string): { key: string; items: AlertItem[] }[] {
  const from = new Date(now); from.setMonth(from.getMonth() - 12);
  const sorted = items.filter((a) => a.kind !== 'learning_done' && new Date(a.created_at) >= from)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const out: { key: string; items: AlertItem[] }[] = [];
  for (const a of sorted) {
    const k = monthKey(new Date(a.created_at));
    const g = out[out.length - 1];
    if (g && g.key === k) g.items.push(a); else out.push({ key: k, items: [a] });
  }
  return out;
}

/** B13 "already answered on another device": answered and not by this device. */
export function answeredElsewhere(a: AlertDetail, deviceId: string | null): boolean {
  if (!a.answered) return false;
  return !deviceId || !a.answered.device_id || a.answered.device_id !== deviceId;
}

/** Outbox args of a B13 answer (client_id = outbox id). */
export const answerArgs = (alertId: string, answer: 'me' | 'not_me', deviceId: string | null) =>
  ({ alert_id: alertId, answer, device_id: deviceId });

/** B13 "Compte" line: the account name (the app has no account number to mask). */
export function accountLine(acc: AlertTx['account']): string | null {
  if (!acc) return null;
  return acc.display_name;
}

/** Which full screen an opened scored alert shows: B13 while it asks (or after "Oui"), else B14. */
export function detailScreen(a: Pick<AlertItem, 'kind' | 'band' | 'score' | 'status'>): 'b13' | 'b14' | null {
  if (!isScored(a)) return null;
  if (a.status === 'confirmed_by_user') return 'b13';
  return bandOf(a) === 'confirm' && a.status === 'awaiting_user' ? 'b13' : 'b14';
}
