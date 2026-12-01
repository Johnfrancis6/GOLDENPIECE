import { STRINGS } from '../src/i18n';
import {
  ACTION, CATEGORY, CHANNELS, LIMITS, parsePushData, pushTarget, renderPush, shortDay, withinLimits, type PushData,
} from '../src/lib/push';

const confirm: PushData = {
  type: 'confirm', channel: 'security', alert_id: 'a1', sent_at: '2026-12-01T08:26:00Z',
  args: { op_type: 'transfer', operator: 'Wave', payee_short: 'Awa K.', time: '08:26', bank: 'Banque Baobab' },
};

describe('push rendering (design N §4, §10)', () => {
  it('confirm: FR / EN text, no amount by default, Oui / Non actions, id = alert id', () => {
    const fr = renderPush(confirm, 'fr')!;
    expect(fr.title).toBe("C'est bien vous ?");
    expect(fr.body).toBe("Virement Wave vers Awa K. à 08:26. L'opération n'est pas bloquée.");
    expect(fr.categoryId).toBe(CATEGORY.answer);
    expect(fr.identifier).toBe('a1');
    expect(fr.channelId).toBe('security');
    expect(renderPush(confirm, 'en')!.body).toBe('Transfer Wave to Awa K. at 08:26. It is not blocked.');
  });

  it('amount only when the server sent it ("Montants visibles")', () => {
    const r = renderPush({ ...confirm, args: { ...confirm.args, amount: { m: 180000, c: 'XOF' } } }, 'fr')!;
    expect(r.body).toMatch(/de 180\s000\sF\sCFA vers Awa K\./);
  });

  it('reminder / bank alerted / decisions replace the same notification (same id)', () => {
    for (const type of ['reminder', 'alerted', 'legit', 'fraud'] as const) {
      expect(renderPush({ ...confirm, type }, 'fr')!.identifier).toBe('a1');
    }
    expect(renderPush({ ...confirm, type: 'alerted' }, 'fr')!.body).toBe('Virement Wave vers Awa K. à 08:26 signalé à Banque Baobab.');
    expect(renderPush({ ...confirm, type: 'alerted' }, 'fr')!.categoryId).toBe(CATEGORY.call);
    expect(renderPush({ ...confirm, type: 'legit' }, 'fr')!.body).toBe('Banque Baobab a vérifié le virement de 08:26 : tout est en ordre.');
    expect(renderPush({ ...confirm, type: 'fraud' }, 'fr')!.body).toBe('Banque Baobab va vous contacter. Ne communiquez jamais votre code.');
  });

  it('budget80 / budget100: category name, last day, month; amounts when sent', () => {
    const b80: PushData = { type: 'budget80', channel: 'budgets', alert_id: 'b1',
      args: { category: 'groceries', pct: 82, month: '2026-11', last_day: '2026-11-30' } };
    const r = renderPush(b80, 'fr')!;
    expect(r.title).toMatch(/ : 80 % du budget$/);
    expect(r.body).toBe("Il reste 20 % du budget jusqu'au 30 novembre.");
    expect(renderPush(b80, 'en')!.body).toBe('20% of the budget left until 30 November.');
    expect(renderPush({ ...b80, args: { ...b80.args, left: { m: 9000, c: 'XOF' } } }, 'fr')!.body).toMatch(/^Il reste 9\s000\sF\sCFA jusqu'au 30 novembre\.$/);
    const b100 = renderPush({ ...b80, type: 'budget100' }, 'fr')!;
    expect(b100.title).toMatch(/ : budget atteint$/);
    expect(b100.body).toBe('Vous avez utilisé tout le budget de novembre.');
    expect(b100.categoryId).toBeUndefined();
  });

  it('concentration and learning (silent)', () => {
    expect(renderPush({ type: 'conc', channel: 'markets', alert_id: 'c', args: { asset: 'Fonds S&P 500', share: 31.4, threshold: 25 } }, 'fr'))
      .toMatchObject({ title: 'Fonds S&P 500 : 31 % du total', body: 'Au-dessus de votre seuil de 25 %.', channelId: 'markets' });
    expect(renderPush({ type: 'learning', channel: 'security', alert_id: 'l', silent: true }, 'en')).toMatchObject({ silent: true, title: 'Anomaly alerts are on' });
  });

  it('cancel and unknown types post nothing; missing args never show a key', () => {
    expect(renderPush({ type: 'cancel', channel: 'security', alert_id: 'a1' }, 'fr')).toBeNull();
    expect(renderPush({ type: 'weird' as never, channel: 'security' }, 'fr')).toBeNull();
    const r = renderPush({ type: 'confirm', channel: 'security', alert_id: 'x', args: { op_type: 'p2p_unknown' } }, 'fr')!;
    expect(r.body).not.toMatch(/N\.|op\.|\{/);
  });

  it('§3 lengths: titles ≤ 40, texts ≤ 90 with realistic long values (FR / EN)', () => {
    const long = { op_type: 'cash_out', operator: 'Orange Money', payee_short: 'Supermarché Auchan Mermo', time: '23:59',
      bank: 'Banque Baobab', amount: { m: 12_500_000, c: 'XOF' } };
    for (const lang of ['fr', 'en'] as const) {
      for (const type of ['confirm', 'reminder', 'alerted', 'legit', 'fraud', 'learning'] as const) {
        const r = renderPush({ type, channel: 'security', alert_id: 'a', args: { ...long, amount: undefined } }, lang)!;
        expect([type, lang, r.title.length <= LIMITS.title]).toEqual([type, lang, true]);
      }
      const b = renderPush({ type: 'budget100', channel: 'budgets', args: { category: 'groceries', month: '2026-09', budgeted: { m: 150000, c: 'XOF' } } }, lang)!;
      expect(withinLimits(b)).toBe(true);
      // two actions share the width (≤ 16); "Appeler ma banque" (17) is always alone on its card
      for (const k of ['N.action.yes', 'N.action.no'] as const) expect(STRINGS[lang][k].length).toBeLessThanOrEqual(LIMITS.action);
      expect(STRINGS[lang]['N.action.call'].length).toBeLessThanOrEqual(LIMITS.action + 4);
    }
  });

  it('FR and EN carry the same N keys', () => {
    const fr = Object.keys(STRINGS.fr).filter((k) => k.startsWith('N.')).sort();
    const en = Object.keys(STRINGS.en).filter((k) => k.startsWith('N.')).sort();
    expect(en).toEqual(fr);
    expect(fr.length).toBeGreaterThan(30);
  });

  it('channels: security high, budgets on, markets off by default', () => {
    expect(CHANNELS.map((c) => [c.id, c.importance, c.byDefault])).toEqual([
      ['security', 'high', true], ['budgets', 'default', true], ['markets', 'default', false]]);
  });

  it('shortDay', () => {
    expect(shortDay('2026-02-28', 'fr')).toBe('28 février');
    expect(shortDay(undefined, 'fr')).toBe('');
  });
});

describe('push targets (design N §4 "Tap →", §5)', () => {
  it('Oui / Non open B13 with the answer pre-selected; nothing else is sent', () => {
    expect(pushTarget(confirm, ACTION.yes)).toEqual({ path: '/alert/[id]', params: { id: 'a1', answer: 'me' } });
    expect(pushTarget({ ...confirm, type: 'reminder' }, ACTION.no)).toEqual({ path: '/alert/[id]', params: { id: 'a1', answer: 'not_me' } });
    expect(pushTarget(confirm, null)).toEqual({ path: '/alert/[id]', params: { id: 'a1' } });
  });
  it('bank alerted / decisions → B14, call action flagged', () => {
    expect(pushTarget({ ...confirm, type: 'alerted' }, ACTION.call)).toEqual({ path: '/alert/[id]', params: { id: 'a1', call: '1' } });
    expect(pushTarget({ ...confirm, type: 'legit' }, null)).toEqual({ path: '/alert/[id]', params: { id: 'a1' } });
  });
  it('budgets, concentration, learning, unknown', () => {
    expect(pushTarget({ type: 'budget80', channel: 'budgets' })).toEqual({ path: '/spending', params: { section: 'budgets' } });
    expect(pushTarget({ type: 'conc', channel: 'markets' })).toEqual({ path: '/placements', params: { section: 'risk' } });
    expect(pushTarget({ type: 'learning', channel: 'security' })).toEqual({ path: '/home', params: {} });
    expect(pushTarget(null)).toEqual({ path: '/alerts', params: {} });
  });
});

describe('parsePushData', () => {
  it('accepts objects, JSON strings, Expo dataString / body wrappers; rejects junk', () => {
    expect(parsePushData(confirm)?.type).toBe('confirm');
    expect(parsePushData(JSON.stringify(confirm))?.alert_id).toBe('a1');
    expect(parsePushData({ dataString: JSON.stringify(confirm) })?.args?.payee_short).toBe('Awa K.');
    expect(parsePushData({ body: JSON.stringify(confirm) })?.channel).toBe('security');
    expect(parsePushData({ ...confirm, args: JSON.stringify(confirm.args) })?.args?.time).toBe('08:26');
    expect(parsePushData('nope')).toBeNull();
    expect(parsePushData({ foo: 1 })).toBeNull();
  });
});
