import {
  activityText, deviceLine, emailInitials, lockDelayValue, notifPrefs, questionnaireDone, sortDevices,
  typedMatches, unlockChoiceOf, unlockMethodFor, unlockOptions, type Device,
} from '../src/lib/settings';
import { STRINGS } from '../src/i18n';

const NOW = new Date(Date.UTC(2026, 11, 1, 9, 30));
const dev = (id: string, last: string, current = false, city: string | null = 'Dakar'): Device =>
  ({ id, model: id, last_active_at: last, first_seen_at: '2026-11-01T00:00:00Z', approx_city: city, is_current: current });

describe('S7 settings helpers', () => {
  it('unlock options follow what the phone offers (S7 §4)', () => {
    expect(unlockOptions('strong')).toEqual(['biometric', 'device', 'pin']);
    expect(unlockOptions('secret')).toEqual(['device', 'pin']);
    expect(unlockOptions('none')).toEqual(['pin']);
  });
  it('unlock method ↔ choice', () => {
    expect(unlockChoiceOf('biometric_weak')).toBe('biometric');
    expect(unlockChoiceOf('device_secret')).toBe('device');
    expect(unlockChoiceOf(undefined)).toBe('pin');
    expect(unlockMethodFor('biometric', 'strong')).toBe('biometric_strong');
    expect(unlockMethodFor('biometric', 'weak')).toBe('biometric_weak');
    expect(unlockMethodFor('pin', 'strong')).toBe('app_pin');
  });
  it('lock delay rounds to 1 / 5 / 15 min', () => {
    expect(lockDelayValue(300)).toBe(300);
    expect(lockDelayValue(120)).toBe(60);
    expect(lockDelayValue(3600)).toBe(900);
  });
  it('questionnaire count and notification defaults', () => {
    expect(questionnaireDone({ income: {}, risk: {}, habits: {} })).toBe(3);
    expect(questionnaireDone(null)).toBe(0);
    expect(notifPrefs(null)).toEqual({ security: true, budgets: true, markets: false });
    expect(notifPrefs({ markets: true })).toEqual({ security: true, budgets: true, markets: true });
  });
  it('profile monogram from the e-mail', () => {
    expect(emailInitials('awa.kone@exemple.sn')).toBe('AK');
    expect(emailInitials('moussa@x.fr')).toBe('MO');
    expect(emailInitials(null)).toBe('?');
  });
});

describe('B23 devices', () => {
  it('current device first, then by last activity', () => {
    const s = sortDevices([dev('a', '2026-11-10T00:00:00Z'), dev('b', '2026-11-30T00:00:00Z'), dev('c', '2026-11-01T00:00:00Z', true)]);
    expect(s.map((d) => d.id)).toEqual(['c', 'b', 'a']);
  });
  it('activity lines FR / EN (B23 §2)', () => {
    expect(activityText(dev('x', '2026-12-01T09:28:00Z'), NOW, 'Africa/Dakar', 'fr')).toBe('Actif maintenant');
    expect(activityText(dev('x', '2026-11-30T21:40:00Z'), NOW, 'Africa/Dakar', 'fr')).toBe('Actif hier, 21:40');
    expect(activityText(dev('x', '2026-12-01T07:05:00Z'), NOW, 'Africa/Dakar', 'en')).toBe('Active today, 07:05');
    expect(activityText(dev('x', '2026-11-12T10:00:00Z'), NOW, 'Africa/Dakar', 'fr')).toBe('Actif le 12 nov.');
    expect(deviceLine(dev('x', '2026-11-30T21:40:00Z', false, 'Thiès'), NOW, 'Africa/Dakar', 'fr')).toBe('Actif hier, 21:40 · Thiès');
    expect(deviceLine(dev('x', '2026-11-30T21:40:00Z', false, null), NOW, 'Africa/Dakar', 'en')).toBe('Active yesterday, 21:40');
  });
  it('S7 / B23 copy exists in both languages', () => {
    const keys = Object.keys(STRINGS.fr).filter((k) => k.startsWith('S7.') || k.startsWith('B23.'));
    expect(keys.length).toBeGreaterThan(80);
    for (const k of keys) expect((STRINGS.en as Record<string, string>)[k]).toBeTruthy();
  });
});

describe('typed delete (B8.8)', () => {
  it('needs the exact word, any case, spaces trimmed', () => {
    expect(typedMatches('supprimer', 'SUPPRIMER')).toBe(true);
    expect(typedMatches('  SUPPRIMER ', 'SUPPRIMER')).toBe(true);
    expect(typedMatches('SUPPRIME', 'SUPPRIMER')).toBe(false);
    expect(typedMatches('', 'DELETE')).toBe(false);
    expect(typedMatches('delete', 'DELETE')).toBe(true);
  });
  it('FR / EN words are the ones the server accepts', () => {
    expect(STRINGS.fr['S7.delete.word']).toBe('SUPPRIMER');
    expect(STRINGS.en['S7.delete.word']).toBe('DELETE');
  });
});
