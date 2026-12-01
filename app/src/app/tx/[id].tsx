/**
 * A3 route /tx/<id>: operation detail on the local row (+ `get_transaction`
 * extras when online), A4 category change → "apply to similar" → outbox.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/app';
import { useSharedData } from '../../state/data';
import { useT } from '../../i18n';
import { useToast } from '../../ui';
import { countryByIso } from '../../lib/countries';
import { Tree, displayLabel, type UserCat } from '../../lib/categories';
import type { Similar } from '../../lib/catstore';
import type { TxRow } from '../../lib/sync';
import { TxDetail, type TxExtra } from '../../screens/tx/TxDetail';
import { ApplySimilarSheet, CategoryPicker } from '../../screens/tx/CategorySheets';
import { WhySheetFor } from '../../screens/alerts/WhySheet';

export default function TxRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { st, api, amountsHidden } = useApp();
  const d = useSharedData();
  const t = useT();
  const toast = useToast();
  const tz = d?.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const engine = d?.engine ?? null;
  const store = engine?.categories ?? null;

  const [tx, setTx] = useState<TxRow | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [queued, setQueued] = useState(false);
  const [users, setUsers] = useState<UserCat[]>([]);
  const [extra, setExtra] = useState<TxExtra | null>(null);
  const [picker, setPicker] = useState(false);
  const [ask, setAsk] = useState<{ cat: string; sim: Similar } | null>(null);
  const [makeRule, setMakeRule] = useState(true);
  const [why, setWhy] = useState(false);
  const decided = useRef(false);

  // local row, user categories, outbox state: re-read after a sync or any local change
  const sub = useCallback((f: () => void) => (engine ? engine.onLocal(f) : () => {}), [engine]);
  const localV = useSyncExternalStore(sub, () => engine?.localVersion ?? 0);
  useEffect(() => {
    if (!store) return;
    let live = true;
    void Promise.all([store.getTx(id), store.users(), store.isPending(id)]).then(([r, u, q]) => {
      if (!live) return;
      setTx(r); setUsers(u); setQueued(q); setLoaded(true);
    });
    return () => { live = false; };
  }, [store, id, d?.txVersion, localV]);

  // extras (counterparty numbers, references, value date, charges): online only, best effort
  useEffect(() => {
    let live = true;
    api.rpc<TxExtra>('get_transaction', { p_id: id }, 0).then((x) => { if (live) setExtra(x); }).catch(() => {});
    return () => { live = false; };
  }, [api, id]);

  const tree = new Tree(t.lang, users);
  const accountName = tx ? d?.home?.accounts.find((a) => a.id === tx.account_id)?.display_name ?? null : null;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/accounts'));
  const queuedNote = d?.state === 'offline';

  const commit = async (cat: string, sim: Similar | null, rule: boolean) => {
    if (!store || !tx) return;
    const r = await store.setCategory(tx, cat, { similarIds: sim?.ids ?? [], createRule: rule });
    void engine?.replay().catch(() => {});
    const name = tree.name(cat) ?? '';
    const base = r.updated > 1 ? t('B22.toast', { n: r.updated, category: name }) : t('toast.categoryChanged');
    const text = [base, r.ruleId ? t('B22.ruleCreated') : null, queuedNote ? t('toast.queued') : null].filter(Boolean).join(' · ');
    toast.show({ kind: queuedNote ? 'queued' : 'success', text });
  };

  const pick = async (cat: string) => {
    setPicker(false);
    if (!store || !tx || cat === tx.category_id) return;
    const sim = await store.similar(tx, cat);
    if (sim.count > 0) {
      decided.current = false;
      setMakeRule(true);
      setAsk({ cat, sim });
    } else await commit(cat, null, false);
  };
  // close / swipe / back = "Seulement celle-ci" (B22 §5)
  const settle = (all: boolean) => {
    if (!ask || decided.current) return;
    decided.current = true;
    const a = ask;
    setAsk(null);
    void commit(a.cat, all ? a.sim : null, all && makeRule);
  };

  return (
    <>
      <TxDetail tx={tx} loaded={loaded || !store} extra={extra} accountName={accountName} hidden={amountsHidden} tz={tz} queued={queued}
        onBack={back} onChangeCategory={() => setPicker(true)}
        onWhy={() => setWhy(true)} />
      {tx?.alert_id ? <WhySheetFor id={tx.alert_id} open={why} onClose={() => setWhy(false)} /> : null}
      <CategoryPicker open={picker} onClose={() => setPicker(false)} tree={tree} selected={tx?.category_id ?? null} onPick={(c) => void pick(c)} />
      {tx ? (
        <ApplySimilarSheet open={!!ask} onClose={() => settle(false)} label={displayLabel(tx)}
          oldName={tree.name(tx.category_id) ?? t('category.uncategorised')} newName={tree.name(ask?.cat) ?? ''}
          count={ask?.sim.count ?? 0} sample={ask?.sim.sample ?? []} tree={tree} tz={tz} hidden={amountsHidden}
          makeRule={makeRule} onMakeRule={setMakeRule} onApply={() => settle(true)} onOnly={() => settle(false)} />
      ) : null}
    </>
  );
}
