/**
 * /trade/new?instrument=<id>&side=buy|sell&retry=<outbox client_id>: S4 P3
 * add trade (B8.2). Saved through the outbox (`add_trade`, routed by
 * apply_mutations since migration 20261205000100). Online: spinner ≤ 1 s, then
 * "Opération ajoutée" (or the server's reason under its field); offline:
 * "Enregistré · en attente de connexion". `retry` reopens a refused item
 * prefilled with its reason; saving replaces it.
 */
import { useCallback, useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/app';
import { useData } from '../../state/data';
import { useT } from '../../i18n';
import { useToast } from '../../ui';
import { countryByIso } from '../../lib/countries';
import { uuidv7 } from '../../lib/uuid';
import type { Portfolio } from '../../lib/portfolio';
import { isoDay, tradeArgs, type Instrument, type Side, type TradeInput } from '../../lib/trade';
import { TradeForm, type TradeFormProps } from '../../screens/placements/TradeForm';

const WAIT_MS = 1000;

export default function TradeRoute() {
  const q = useLocalSearchParams<{ instrument?: string; side?: string; retry?: string }>();
  const { api, st } = useApp();
  const d = useData();
  const t = useT();
  const toast = useToast();
  const engine = d.engine;
  const tz = d.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const ref = d.boot?.profile.ref_currency ?? d.home?.ref_currency ?? 'XOF';
  const [pf, setPf] = useState<Portfolio | null>(null);
  const [initial, setInitial] = useState<TradeFormProps['initial'] | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const search = useCallback(async (s: string): Promise<Instrument[]> => api.rpc<Instrument[]>('search_instruments', { p_q: s }), [api]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const cached = engine ? await engine.cached<Portfolio>('get_portfolio').catch(() => null) : null;
      const p = cached?.data ?? null;
      let init: NonNullable<TradeFormProps['initial']> = { side: q.side === 'sell' ? 'sell' : 'buy' };
      let why: string | null = null;
      if (q.retry && engine) {
        const it = (await engine.pending()).find((x) => x.client_id === q.retry);
        if (it) {
          const a = JSON.parse(it.args) as Record<string, string | number>;
          const dec = (v: number) => (t.lang === 'fr' ? String(v).replace('.', ',') : String(v));
          const e = (c: string) => (c === 'USD' || c === 'EUR' ? 100 : 1);
          init = {
            side: a.side as Side, date: String(a.trade_date), qtyText: dec(Number(a.quantity)), currency: String(a.currency),
            priceText: dec(Number(a.price_minor) / e(String(a.currency))), feesText: Number(a.fees_minor) ? dec(Number(a.fees_minor) / e(String(a.currency))) : '',
            instrument: { id: String(a.instrument_id), name: String(a.instrument_id), class: '', currency: String(a.currency), proxy_of: null },
          };
          why = it.reason_key;
        }
      }
      const id = (init.instrument?.id ?? q.instrument) || null;
      if (id) {
        const pos = p?.positions.find((x) => x.instrument_id === id);
        let instr: Instrument | null = pos ? { id, name: pos.name, class: pos.class, currency: pos.currency, proxy_of: pos.proxy_of } : null;
        if (!instr) instr = (await search(id).catch(() => [] as Instrument[])).find((x) => x.id === id) ?? null;
        init.instrument = instr ?? init.instrument ?? null;
      }
      if (!live) return;
      setPf(p); setInitial(init); setReason(why); setFormKey((k) => k + 1);
    })();
    return () => { live = false; };
  }, [engine, q.instrument, q.side, q.retry, search, t.lang]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/placements'));
  const holdingOf = (id: string) => {
    const x = pf?.positions.find((p) => p.instrument_id === id);
    return x ? { qty: x.qty, currency: x.currency } : null;
  };

  const save = async (x: TradeInput) => {
    if (!engine) return;
    setSaving(true);
    try {
      if (q.retry) await engine.discard(q.retry);
      const cid = await engine.enqueue('add_trade', tradeArgs(uuidv7(), x));
      // wait ≤ 1 s for the server's answer on this item (B18 §2 "saving online")
      const answer = await new Promise<{ kind: 'applied' | 'rejected' | 'conflict'; reason?: string } | null>((resolve) => {
        const off = engine.onReplay((e) => {
          if (e.client_id !== cid) return;
          off(); resolve(e.kind === 'rejected' ? { kind: 'rejected', reason: e.reason_key } : { kind: e.kind });
        });
        setTimeout(() => { off(); resolve(null); }, WAIT_MS);
        void engine.replay().catch(() => {});
      });
      if (answer?.kind === 'rejected') {
        await engine.discard(cid);
        setReason(answer.reason ?? 'mutations.rejected');
        setInitial({ ...x, instrument: x.instrument, currency: x.currency });
        setFormKey((k) => k + 1);
        return;
      }
      toast.show(answer?.kind === 'applied' ? { text: t('TR.added') } : { kind: 'queued', text: t('TR.queued') });
      back();
    } finally {
      setSaving(false);
    }
  };

  if (!initial) return null;
  return (
    <TradeForm key={formKey} initial={initial} reason={reason} today={isoDay(new Date(d.now), tz)} refCurrency={ref}
      holdingOf={holdingOf} onSearch={search} onSave={(x) => void save(x)} onClose={back} saving={saving} />
  );
}
