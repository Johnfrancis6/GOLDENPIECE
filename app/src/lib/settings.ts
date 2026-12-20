/**
 * S7 Settings (B8.7) — pure helpers: unlock methods the phone offers, values
 * shown on the rows, questionnaire progress, B23 device lines. Unit-tested.
 */
import { formatDate, formatTime, type Lang } from './format';
import type { SecurityLevel, UnlockMethod } from './security';

export type ThemeChoice = 'system' | 'dark' | 'light';
export type Channel = 'security' | 'budgets' | 'markets';
export type NotifPrefs = Record<Channel, boolean>;

export const CURRENCIES = ['XOF', 'XAF', 'EUR', 'USD'] as const;
export type RefCurrency = (typeof CURRENCIES)[number];
export const LOCK_DELAYS_S = [60, 300, 900] as const;
export const DEFAULT_NOTIF: NotifPrefs = { security: true, budgets: true, markets: false };

/** S7 §2 Déverrouillage: Empreinte / Code du téléphone / Code de l'app, within what the phone allows (§4). */
export type UnlockChoice = 'biometric' | 'device' | 'pin';
export function unlockOptions(level: SecurityLevel): UnlockChoice[] {
  switch (level) {
    case 'strong': case 'weak': return ['biometric', 'device', 'pin'];
    case 'secret': return ['device', 'pin'];
    default: return ['pin'];
  }
}
export function unlockChoiceOf(m: UnlockMethod | undefined): UnlockChoice {
  if (m === 'biometric_strong' || m === 'biometric_weak') return 'biometric';
  if (m === 'device_secret') return 'device';
  return 'pin';
}
/** New unlock method for a choice; sensitive actions keep the strongest secret the plan had. */
export function unlockMethodFor(choice: UnlockChoice, level: SecurityLevel): UnlockMethod {
  if (choice === 'biometric') return level === 'strong' ? 'biometric_strong' : 'biometric_weak';
  if (choice === 'device') return 'device_secret';
  return 'app_pin';
}

/** Lock delay value: "1 min" / "5 min" / "15 min" (any other server value rounds to the closest). */
export function lockDelayValue(s: number): (typeof LOCK_DELAYS_S)[number] {
  return LOCK_DELAYS_S.reduce((a, b) => (Math.abs(b - s) < Math.abs(a - s) ? b : a));
}

/** O14 sections answered, "3/4". */
export const Q_SECTIONS = ['income', 'goals', 'risk', 'habits'] as const;
export function questionnaireDone(q: Record<string, unknown> | null | undefined): number {
  return Q_SECTIONS.filter((s) => !!q?.[s]).length;
}

export function notifPrefs(p: Partial<NotifPrefs> | null | undefined): NotifPrefs {
  return { ...DEFAULT_NOTIF, ...(p ?? {}) };
}

/** C21 initials of an e-mail ("awa.kone@x" → "AK", "moussa@x" → "MO"). */
export function emailInitials(email: string | null | undefined): string {
  const local = (email ?? '').split('@')[0].replace(/[^A-Za-z0-9._-]/g, '');
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (local.slice(0, 2) || '?').toUpperCase();
}

// ── B23 devices ─────────────────────────────────────────────────────────────
export type Device = {
  id: string; model: string; last_active_at: string; first_seen_at: string;
  approx_city?: string | null; is_current: boolean;
};

/** Current device first, then by last activity (B23 §1). */
export function sortDevices(d: Device[]): Device[] {
  return [...d].sort((a, b) => (a.is_current !== b.is_current ? (a.is_current ? -1 : 1)
    : b.last_active_at.localeCompare(a.last_active_at)));
}

const dayNo = (d: Date, tz: string) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return Date.parse(p + 'T00:00:00Z') / 86_400_000;
};

/** "Actif maintenant" (≤ 5 min or current device) · "Actif aujourd'hui, 09:12" · "Actif hier, 21:40" · "Actif le 12 nov." */
export function activityText(d: Device, now: Date, tz: string, lang: Lang): string {
  const at = new Date(d.last_active_at);
  const fr = lang === 'fr';
  if (d.is_current || (now.getTime() - at.getTime()) < 5 * 60_000) return fr ? 'Actif maintenant' : 'Active now';
  const days = dayNo(now, tz) - dayNo(at, tz);
  const time = formatTime(at, tz);
  if (days <= 0) return fr ? `Actif aujourd’hui, ${time}` : `Active today, ${time}`;
  if (days === 1) return fr ? `Actif hier, ${time}` : `Active yesterday, ${time}`;
  const date = formatDate(at, tz, lang, new Date(now).getUTCFullYear() !== at.getUTCFullYear());
  return fr ? `Actif le ${date}` : `Active ${date}`;
}

/** Row line: activity · city (city omitted when unknown). */
export function deviceLine(d: Device, now: Date, tz: string, lang: Lang): string {
  const a = activityText(d, now, tz, lang);
  return d.approx_city ? `${a} · ${d.approx_city}` : a;
}

/** C10 typed delete (B8.8): exact word, case-insensitive, surrounding spaces ignored. */
export function typedMatches(input: string, word: string): boolean {
  return input.trim().toLocaleUpperCase('fr') === word.toLocaleUpperCase('fr');
}
