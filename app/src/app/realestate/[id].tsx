/**
 * /realestate/<id|new>?retry=<outbox client_id>: S4 P4 real estate (B8.3).
 * New → `upsert_real_estate` with the first valuation; editing → name / country
 * through `upsert_real_estate` (base_version; a new estimate rides along),
 * or only "Nouvelle estimation" → `add_valuation`. Outbox flow as P3: online
 * spinner ≤ 1 s then a toast; offline "Enregistré · en attente de connexion";
 * a refusal reopens the form with the reason; a version conflict reloads the
 * property and says so.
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
import { isFormCurrency, minorToText, realEstateArgs, valuationArgs, type RealEstateInput } from '../../lib/holdings';
import { reStale, type Portfolio } from '../../lib/portfolio';
import { enqueueAndWait } from '../../state/outboxSave';
import { RealEstateForm, type RealEstateCurrent, type RealEstateSave } from '../../screens/placements/RealEstateForm';

export default function RealEstateRoute() {
  const q = useLocalSearchParams<{ id: string; retry?: string }>();
  const { st } = useApp();
  const d = useData();
  const t = useT();
  const toast = useToast();
  const engine = d.engine;
  const tz = d.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const ref = d.boot?.profile.ref_currency ?? d.home?.ref_currency ?? 'XOF';
  const today = isoDay(new Date(d.now), tz);
  const [initial, setInitial] = useState<RealEstateInput | null>(null);
  const [current, setCurrent] = useState<RealEstateCurrent | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      const cached = engine ? await (reload ? engine.refresh<Portfolio>('get_portfolio') : engine.cached<Portfolio>('get_portfolio')).catch(() => null) : null;
      const row = q.id && q.id !== 'new' ? cached?.data.real_estate.find((x) => x.id === q.id) ?? null : null;
      const fallback: RealEstateInput['currency'] = isFormCurrency(ref) ? ref : 'XOF';
      let init: RealEstateInput = row
        ? { id: row.id, rowVersion: row.row_version, name: row.name, country: row.country, currency: isFormCurrency(row.currency) ? row.currency : fallback, valueText: '', valuedOn: null }
        : { id: null, rowVersion: null, name: '', country: st.country ?? null, currency: fallback, valueText: '', valuedOn: null };
      let why: string | null = reload ? 'conflict' : null;
      if (q.retry && engine && !reload) {
        const it = (await engine.pending()).find((x) => x.client_id === q.retry);
        if (it) {
          const a = JSON.parse(it.args) as Record<string, unknown>;
          const cur = isFormCurrency(String(a.currency)) ? (String(a.currency) as RealEstateInput['currency']) : init.currency;
          if (it.rpc === 'upsert_real_estate') {
            init = { ...init, name: String(a.name ?? ''), country: (a.country as string | null) ?? null, currency: cur,
              valueText: a.value_minor != null && !row ? minorToText(Number(a.value_minor), cur, t.lang) : '', valuedOn: (a.valued_on as string | null) ?? null };
          }
          why = it.reason_key;
        }
      }
      if (!live) return;
      setInitial(init); setReason(why);
      setCurrent(row ? { value: row.value ?? null, valued_on: row.valued_on, stale: reStale(row, d.now) } : null);
      setFormKey((k) => k + 1);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, q.id, q.retry, reload, t.lang]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/placements'));

  const save = async (x: RealEstateSave) => {
    if (!engine || !initial) return;
    const changed = x.kind === 'create' || x.input.name.trim() !== initial.name || x.input.country !== initial.country;
    let rpc: string, args: Record<string, unknown>, done: string;
    if (x.kind === 'create') {
      rpc = 'upsert_real_estate'; args = realEstateArgs(uuidv7(), x.input); done = t('RE.added');
    } else if (changed) {
      rpc = 'upsert_real_estate'; args = realEstateArgs(uuidv7(), x.input); done = t('FORM.saved');
      if (x.valuation) {
        const v = valuationArgs(x.input.id as string, x.valuation.valueText, x.valuation.date, x.input.currency);
        args.value_minor = v.value_minor; args.valued_on = v.valued_on;
      }
    } else if (x.valuation) {
      rpc = 'add_valuation'; args = valuationArgs(x.input.id as string, x.valuation.valueText, x.valuation.date, x.input.currency); done = t('RE.valued');
    } else {
      back(); return;
    }
    setSaving(true);
    try {
      if (q.retry) await engine.discard(q.retry);
      const { cid, answer } = await enqueueAndWait(engine, rpc, args);
      if (answer?.kind === 'rejected') {
        await engine.discard(cid);
        setReason(answer.reason ?? 'mutations.rejected');
        setInitial({ ...x.input, valueText: x.kind === 'create' ? x.input.valueText : '' });
        setFormKey((k) => k + 1);
        return;
      }
      if (answer?.kind === 'conflict') { setReload((n) => n + 1); return; }
      toast.show(answer?.kind === 'applied' ? { text: done } : { kind: 'queued', text: t('TR.queued') });
      back();
    } finally {
      setSaving(false);
    }
  };

  if (!initial) return null;
  return (
    <RealEstateForm key={formKey} initial={initial} current={current} reason={reason} today={today} refCurrency={ref}
      homeCountry={st.country ?? null} onSave={(x) => void save(x)} onClose={back} saving={saving} />
  );
}
