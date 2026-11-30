import { memoryDb } from './nodeDb';
import { migrate } from '../src/lib/db/schema';
import { SyncEngine, PARK_REASON, type TxRow } from '../src/lib/sync';
import { CategoryStore } from '../src/lib/catstore';
import { Tree, normText, pickRule, proposeRule, ruleMatches, similarKey, type Rule } from '../src/lib/categories';

type Call = { name: string; args: Record<string, unknown> };

const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
function srv(i: number, o: Partial<{ cp: string; label: string; cat: string | null; src: string; rv: number; upd: string; ts: string }> = {}) {
  return {
    id: id(i), account_id: 'a1', booking_ts: o.ts ?? `2026-11-${String(1 + (i % 28)).padStart(2, '0')}T10:00:00Z`, status: 'BOOK',
    cdt_dbt_ind: 'DBIT', amount: { m: 1000 * i, c: 'XOF' }, amount_ref: 1000 * i, label: o.label ?? 'PAIEMENT', cp_name: o.cp ?? `Shop ${i}`,
    category_id: o.cat === undefined ? 'other' : o.cat, category_source: o.src ?? 'keyword', op_type: null, alert_id: null,
    row_version: o.rv ?? 1, updated_at: o.upd ?? `2026-11-20T00:00:${String(i % 60).padStart(2, '0')}Z`,
  };
}

async function setup(rows: ReturnType<typeof srv>[], answer: (c: Call) => unknown = () => ({ results: [] })) {
  const db = memoryDb();
  await migrate(db);
  const calls: Call[] = [];
  let serverRows = rows;
  const rpc = async (name: string, args: Record<string, unknown> = {}) => {
    calls.push({ name, args });
    if (name === 'sync_transactions') return { items: serverRows, next_cursor: 'z|z', has_more: false } as never;
    return answer({ name, args }) as never;
  };
  const eng = new SyncEngine(db, rpc, () => 1_000);
  await eng.syncTransactions();
  const store = new CategoryStore(db, eng, () => 1_000);
  return { db, eng, store, calls, setRows: (r: ReturnType<typeof srv>[]) => { serverRows = r; } };
}
const tx = async (s: CategoryStore, i: number) => (await s.getTx(id(i))) as TxRow;

describe('matching (same as core.norm_text / core.rule_matches)', () => {
  it('folds accents then lower-cases', () => {
    expect(normText('KOLA SUPERMARCHÉ Àbidjan')).toBe('kola supermarche abidjan');
    expect(normText(null)).toBe('');
  });
  it('contains / equals on remittance and payee', () => {
    const t = { id: 'x', label: 'Achat carte 12/11', cp_name: 'Kola Supermarché' };
    expect(ruleMatches({ field: 'remittance', type: 'contains', pattern: 'KOLA SUPERMARCHE' }, t)).toBe(true);
    expect(ruleMatches({ field: 'remittance', type: 'contains', pattern: 'carte 12' }, t)).toBe(true);
    expect(ruleMatches({ field: 'cp_key', type: 'equals', pattern: 'kola supermarché' }, t)).toBe(true);
    expect(ruleMatches({ field: 'cp_key', type: 'equals', pattern: 'kola' }, t)).toBe(false);
    expect(ruleMatches({ field: 'remittance', type: 'contains', pattern: '  ' }, t)).toBe(false);
  });
  it('picks the longest matching user rule, never a keyword rule', () => {
    const rules: Rule[] = [
      { id: 'a', field: 'remittance', type: 'contains', pattern: 'KOLA', category_id: 'groceries', source: 'user' },
      { id: 'b', field: 'remittance', type: 'contains', pattern: 'KOLA SUPERMARCHÉ', category_id: 'groceries.supermarket', source: 'ai' },
      { id: 'c', field: 'remittance', type: 'contains', pattern: 'KOLA SUPERMARCHÉ DAKAR', category_id: 'other', source: 'keyword' },
    ];
    expect(pickRule(rules, { id: 't', label: null, cp_name: 'KOLA SUPERMARCHE DAKAR' })?.id).toBe('b');
    expect(pickRule(rules, { id: 't', label: null, cp_name: 'Orange' })).toBeNull();
  });
  it('similar key and proposed rule use the payee, else the label, in capitals', () => {
    expect(similarKey({ id: 'x', label: 'x', cp_name: '  Kola   Supermarché ' })).toBe('kola supermarche');
    expect(similarKey({ id: 'x', label: 'Retrait GAB', cp_name: null })).toBe('retrait gab');
    expect(proposeRule({ id: 'x', label: null, cp_name: 'Kola Supermarché' }, 'groceries'))
      .toEqual({ field: 'remittance', type: 'contains', pattern: 'KOLA SUPERMARCHÉ', category_id: 'groceries' });
  });
});

describe('tree', () => {
  const users = [
    { id: 'u1', parent_id: 'groceries', name: 'Boulangerie', badge: null, hidden: 0 },
    { id: 'u2', parent_id: null, name: 'Animaux', badge: 'Loisirs', hidden: 0 },
    { id: 'u3', parent_id: 'u2', name: 'Vétérinaire', badge: null, hidden: 0 },
    { id: 'u4', parent_id: null, name: 'Caché', badge: null, hidden: 1 },
  ];
  const tr = new Tree('fr', users);
  it('orders roots: defaults, user roots after Transferts, Autres last; hidden left out', () => {
    const r = tr.roots().map((n) => n.id);
    expect(r.slice(0, 2)).toEqual(['groceries', 'transport']);
    expect(r.slice(-3)).toEqual(['transfers', 'u2', 'other']);
    expect(r).not.toContain('u4');
  });
  it('names, roots, badges and families', () => {
    expect(tr.name('groceries.market')).toBe('Marché');
    expect(new Tree('en').name('groceries.market')).toBe('Market');
    expect(tr.root('u1')).toBe('groceries');
    expect(tr.root('u3')).toBe('u2');
    expect(tr.badge('u1')).toBe('Courses');
    expect(tr.badge('u3')).toBe('Loisirs');
    expect(tr.badge('nope')).toBe('Autres');
    expect(tr.family('groceries')).toEqual(['groceries', 'groceries.market', 'groceries.supermarket', 'groceries.shop', 'u1']);
    expect(tr.children('u2').map((n) => n.name)).toEqual(['Vétérinaire']);
  });
});

describe('category change → outbox → apply to similar → rule', () => {
  const rows = [
    srv(1, { cp: 'Kola Supermarché', cat: 'other' }),
    srv(2, { cp: 'KOLA SUPERMARCHÉ', cat: 'other' }),
    srv(3, { cp: 'kola supermarche', cat: 'groceries', src: 'user_rule' }),
    srv(4, { cp: 'Kola Supermarché', cat: null, src: 'none' }),
    srv(5, { cp: 'Kola Supermarché Plateau', cat: 'other' }),
    srv(6, { cp: 'Orange Money', cat: 'bills' }),
  ];

  it('finds the other operations with the same label not already in the new category', async () => {
    const { store } = await setup(rows);
    const s = await store.similar(await tx(store, 1), 'groceries');
    expect(s.ids.sort()).toEqual([id(2), id(4)]);
    expect(s.count).toBe(2);
    expect(s.sample.length).toBe(2);
  });

  it('applies locally at once, queues one set_category, creates the rule, and survives a sync until the server answers', async () => {
    const { store, eng, calls, setRows } = await setup(rows, ({ name, args }) => {
      if (name !== 'apply_mutations') throw new Error(name);
      return { results: [] }; // server silent: item stays queued
    });
    const t1 = await tx(store, 1);
    const s = await store.similar(t1, 'groceries');
    const r = await store.setCategory(t1, 'groceries', { similarIds: s.ids, createRule: true });
    expect(r.updated).toBe(3);
    expect(r.ruleId).toBeTruthy();
    for (const i of [1, 2, 4]) expect((await tx(store, i)).category_id).toBe('groceries');
    expect((await tx(store, 5)).category_id).toBe('other');
    const out = await eng.pending();
    expect(out.length).toBe(1);
    const a = JSON.parse(out[0].args);
    expect(out[0].rpc).toBe('set_category');
    expect(a).toMatchObject({ tx_id: id(1), category_id: 'groceries', base_version: 1, apply_to_similar: true, create_rule: true,
      rule: { field: 'remittance', type: 'contains', pattern: 'KOLA SUPERMARCHÉ' } });
    expect(a.similar_ids.sort()).toEqual([id(2), id(4)]);
    expect((await store.rules()).map((x) => [x.pattern, x.category_id, x.pending])).toEqual([['KOLA SUPERMARCHÉ', 'groceries', 1]]);

    // a sync brings the old server value: the queued change stays on top
    setRows(rows.map((x) => ({ ...x, updated_at: '2026-11-21T00:00:00Z' })));
    await eng.syncTransactions();
    expect((await tx(store, 2)).category_id).toBe('groceries');
    expect((await tx(store, 2)).category_source).toBe('user');
    void calls;
  });

  it('applied → overlay ends (server rows win again)', async () => {
    const { store, eng, setRows } = await setup(rows, ({ args }) => ({
      results: (args.p_items as { client_id: string }[]).map((i) => ({ client_id: i.client_id, status: 'applied' })),
    }));
    await store.setCategory(await tx(store, 1), 'groceries');
    await eng.replay();
    expect(await eng.pending()).toEqual([]);
    setRows([{ ...rows[0], category_id: 'groceries', category_source: 'user', row_version: 2, updated_at: '2026-11-22T00:00:00Z' }]);
    await eng.syncTransactions();
    expect((await tx(store, 1)).category_id).toBe('groceries');
  });

  it('conflict / rejection → the old category comes back', async () => {
    const { store, eng } = await setup(rows, ({ args }) => ({
      results: (args.p_items as { client_id: string }[]).map((i) => ({ client_id: i.client_id, status: 'conflict', current: {} })),
    }));
    const events: string[] = [];
    eng.onReplay((e) => events.push(e.kind));
    await store.setCategory(await tx(store, 4), 'groceries');
    expect((await tx(store, 4)).category_id).toBe('groceries');
    await eng.replay();
    expect((await tx(store, 4)).category_id).toBeNull();
    expect((await tx(store, 4)).category_source).toBe('none');
    expect(events).toEqual(['conflict']);
  });

  it('an RPC the server does not route yet is parked, not dropped (retried at next app open)', async () => {
    let n = 0;
    const { store, eng } = await setup(rows, ({ args }) => {
      n++;
      return { results: (args.p_items as { client_id: string }[]).map((i) => ({ client_id: i.client_id, status: 'rejected', reason_key: PARK_REASON })) };
    });
    await store.setCategory(await tx(store, 1), 'groceries');
    await eng.replay();
    await eng.replay();
    expect(n).toBe(1);
    const p = await eng.pending();
    expect(p.length).toBe(1);
    expect(p[0].state).toBe('queued');
    expect((await tx(store, 1)).category_id).toBe('groceries');
    await eng.wakeOutbox();
    await eng.replay();
    expect(n).toBe(2);
  });
});

describe('rules and categories editor (B22)', () => {
  it('upsert / edit / delete a rule, each queued', async () => {
    const { store, eng } = await setup([]);
    const rid = await store.upsertRule({ pattern: ' kola  supermarché ', category_id: 'groceries' });
    await store.upsertRule({ id: rid, pattern: 'KOLA', category_id: 'groceries.supermarket' });
    expect((await store.rules()).map((r) => [r.pattern, r.category_id])).toEqual([['KOLA', 'groceries.supermarket']]);
    await store.deleteRule(rid);
    expect(await store.rules()).toEqual([]);
    expect((await eng.pending()).map((p) => p.rpc)).toEqual(['upsert_rule', 'upsert_rule', 'delete_rule']);
  });

  it('deleting a category moves its operations (and its sub-categories) to the parent', async () => {
    const { store, eng } = await setup([srv(1, { cat: 'groceries.market' }), srv(2, { cat: 'groceries.market' })]);
    const sub = await store.upsertCategory({ parent_id: 'groceries', name: 'Boulangerie' });
    const root = await store.upsertCategory({ parent_id: null, name: 'Animaux', badge: 'Loisirs' });
    const child = await store.upsertCategory({ parent_id: root, name: 'Véto' });
    await store.setCategory(await tx(store, 1), sub);
    await store.setCategory(await tx(store, 2), child);
    await store.upsertRule({ pattern: 'VETO', category_id: child });
    let tree = new Tree('fr', await store.users());
    expect(tree.name(sub)).toBe('Boulangerie');
    expect(await store.deleteCategory(sub, tree)).toBe(1);
    expect((await tx(store, 1)).category_id).toBe('groceries');
    tree = new Tree('fr', await store.users());
    expect(await store.deleteCategory(root, tree)).toBe(1);
    expect((await tx(store, 2)).category_id).toBe('other');
    expect((await store.rules())[0].category_id).toBe('other');
    tree = new Tree('fr', await store.users());
    expect(tree.has(root)).toBe(false);
    expect(tree.has(child)).toBe(false);
    expect(await store.deleteCategory('groceries', tree)).toBe(0);
    expect((await eng.pending()).filter((p) => p.rpc === 'upsert_category').length).toBe(5);
  });

  it('month stats count operations and money out per category', async () => {
    const { store } = await setup([
      srv(1, { cat: 'groceries', ts: '2026-11-03T10:00:00Z' }), srv(2, { cat: 'groceries', ts: '2026-11-04T10:00:00Z' }),
      srv(3, { cat: 'groceries', ts: '2026-10-04T10:00:00Z' }),
    ]);
    const m = await store.monthStats('2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z');
    expect(m.get('groceries')).toEqual({ ops: 2, spentMinor: 3000 });
  });

  it('server copy replaces synced rows, keeps pending ones, ignores keyword rules', async () => {
    const { store } = await setup([]);
    const mine = await store.upsertRule({ pattern: 'LOCAL', category_id: 'groceries' });
    await store.applyServer({
      tree: [{ id: 's1', parent_id: 'transport', name: 'Gbaka', is_user: true }, { id: 'groceries', parent_id: null, name: 'Courses', is_user: false }],
      rules: [{ id: 'r1', field: 'remittance', type: 'contains', pattern: 'SOTRA', category_id: 'transport', source: 'ai' },
        { id: 'k1', field: 'remittance', type: 'contains', pattern: 'orange', category_id: 'bills', source: 'keyword' }],
    });
    expect((await store.rules()).map((r) => r.id).sort()).toEqual(['r1', mine].sort());
    expect((await store.users()).map((u) => u.name)).toEqual(['Gbaka']);
  });
  it('once the outbox is empty, the server copy settles pending rows (B7.4)', async () => {
    const { store, eng } = await setup([], (c) => (c.name === 'apply_mutations'
      ? { results: (c.args.p_items as { client_id: string }[]).map((x) => ({ client_id: x.client_id, status: 'applied', result: {} })) }
      : { etag: 'e1', not_modified: false, data: { tree: [], rules: [{ id: 'r9', field: 'remittance', type: 'contains', pattern: 'SRV', category_id: 'transport', source: 'user' }] } }));
    const cat = await store.upsertCategory({ parent_id: null, name: 'Tontine' });
    expect(cat).toMatch(/^u:[0-9a-f-]{36}$/);
    await store.upsertRule({ pattern: 'gone', category_id: 'groceries' });
    await eng.replay();
    await store.syncServer();
    expect((await store.rules()).map((r) => r.id)).toEqual(['r9']);
    expect(await store.users()).toEqual([]);
  });
});
