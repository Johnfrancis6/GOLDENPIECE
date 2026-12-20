/**
 * /debt/<id|new>?retry=<outbox client_id>: S4 P5 debt (B8.3), saved with
 * `upsert_debt` (B4, routed by apply_mutations since B6) through the outbox:
 * online spinner ≤ 1 s then a toast; offline "Enregistré · en attente de
 * connexion"; a refusal reopens the form with the reason; a version conflict
 * reloads the debt and says so.
 */
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/app';
import { useData } from '../../state/data';
import { useT } from '../../i18n';
import { useToast } from '../../ui';
import { countryByIso } from '../../lib/countries';
import { uuidv7 } from '../../lib/uuid';
import { isoDay } from '../../lib/trade';
import { bpToText, debtArgs, isFormCurrency, minorToText, type DebtInput } from '../../lib/holdings';
import type { Portfolio } from '../../lib/portfolio';
import { enqueueAndWait } from '../../state/outboxSave';
import { DebtForm } from '../../screens/placements/DebtForm';

export default function DebtRoute() {
  const q = useLocalSearchParams<{ id: string; retry?: string }>();
  const { st } = useApp();
  const d = useData();
  const t = useT();
  const toast = useToast();
  const engine = d.engine;
  const tz = d.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const ref = d.boot?.profile.ref_currency ?? d.home?.ref_currency ?? 'XOF';
  const today = isoDay(new Date(d.now), tz);
  const [initial, setInitial] = useState<DebtInput | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      const cached = engine ? await (reload ? engine.refresh<Portfolio>('get_portfolio') : engine.cached<Portfolio>('get_portfolio')).catch(() => null) : null;
      const row = q.id && q.id !== 'new' ? cached?.data.debts.find((x) => x.id === q.id) ?? null : null;
      const fallback: DebtInput['currency'] = isFormCurrency(ref) ? ref : 'XOF';
      let init: DebtInput = { id: null, rowVersion: null, name: '', lender: '', currency: fallback, balanceText: '', rateText: '', paymentText: '', start: null, end: null, principalMinor: null };
      if (row) {
        const cur = isFormCurrency(row.currency) ? row.currency : fallback;
        init = {
          id: row.id, rowVersion: row.row_version, name: row.name, lender: row.lender ?? '', currency: cur,
          balanceText: row.balance ? minorToText(row.balance.m, cur, t.lang) : '', rateText: bpToText(row.rate_bp, t.lang),
          paymentText: row.monthly_payment ? minorToText(row.monthly_payment.m, cur, t.lang) : '',
          start: row.start_date ?? null, end: row.end_date ?? null, principalMinor: row.principal?.m ?? null,
        };
      }
      let why: string | null = reload ? 'conflict' : null;
      if (q.retry && engine && !reload) {
        const it = (await engine.pending()).find((x) => x.client_id === q.retry);
        if (it) {
          const a = JSON.parse(it.args) as Record<string, unknown>;
          const cur = isFormCurrency(String(a.currency)) ? (String(a.currency) as DebtInput['currency']) : init.currency;
          init = {
            ...init, name: String(a.name ?? ''), lender: String(a.lender ?? ''), currency: cur,
            balanceText: a.balance_minor != null ? minorToText(Number(a.balance_minor), cur, t.lang) : '',
            rateText: a.annual_rate_bp != null ? bpToText(Number(a.annual_rate_bp), t.lang) : '',
            paymentText: a.monthly_payment_minor != null ? minorToText(Number(a.monthly_payment_minor), cur, t.lang) : '',
            start: (a.start_date as string | null) ?? null, end: (a.end_date as string | null) ?? null,
          };
          why = it.reason_key;
        }
      }
      if (!live) return;
      setInitial(init); setReason(why); setFormKey((k) => k + 1);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, q.id, q.retry, reload, t.lang]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/placements'));

  const save = async (x: DebtInput) => {
    if (!engine) return;
    setSaving(true);
    try {
      if (q.retry) await engine.discard(q.retry);
      const { cid, answer } = await enqueueAndWait(engine, 'upsert_debt', debtArgs(uuidv7(), x));
      if (answer?.kind === 'rejected') {
        await engine.discard(cid);
        setReason(answer.reason ?? 'mutations.rejected');
        setInitial(x);
        setFormKey((k) => k + 1);
        return;
      }
      if (answer?.kind === 'conflict') { setReload((n) => n + 1); return; }
      toast.show(answer?.kind === 'applied' ? { text: t(x.id ? 'FORM.saved' : 'DB.added') } : { kind: 'queued', text: t('TR.queued') });
      back();
    } finally {
      setSaving(false);
    }
  };

  if (!initial) return null;
  return <DebtForm key={formKey} initial={initial} reason={reason} today={today} refCurrency={ref} onSave={(x) => void save(x)} onClose={back} saving={saving} />;
}
