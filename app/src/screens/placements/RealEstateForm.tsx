/**
 * S4 P4 real estate (B8.3, blocks/b18-form.md, S4 §3): C12 sub-page with `x`
 * (C10 "Abandonner la saisie ?" when something was typed). New property:
 * Nom · Pays (search sheet) · Devise · Valeur + Date d'estimation (first
 * valuation, required). Editing: Nom · Pays · Devise (fixed once created), the
 * latest estimate, and "Nouvelle estimation" (Valeur + Date) as the main
 * action. Pinned "Enregistrer" + offline caption. Server refusals come back
 * under their field. Pure view.
 */
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { Card, Dialog, Input, Sheet, Txt } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { formatAmount } from '../../lib/format';
import { exponent } from '../../lib/money';
import { byName, countryByIso, searchCountries, suggestions, type Country } from '../../lib/countries';
import { RE_ORDER, firstOf, validateRealEstate, validateValuation, type RealEstateErrors, type RealEstateInput, type FieldError } from '../../lib/holdings';
import type { TradeCurrency } from '../../lib/trade';
import { CurrencySheet, DateSheet, DecimalField, FormFooter, FormHeader, PickField, SYMBOL, fmtDay } from './FormPieces';
import { WarningTag } from './Portfolio';

const M = T.layout.screenMargin;
const FM = T.block.form;

export type RealEstateCurrent = { value: { m: number; c: string } | null; valued_on: string | null; stale: boolean };
export type RealEstateSave = { kind: 'create' | 'edit'; input: RealEstateInput; valuation: { valueText: string; date: string } | null };
export type RealEstateFormProps = {
  initial: RealEstateInput;
  /** editing: the latest estimate shown above "Nouvelle estimation" */
  current?: RealEstateCurrent | null;
  reason?: string | null;
  today: string;
  refCurrency: string;
  /** the user's country, suggested first */
  homeCountry?: string | null;
  onSave: (x: RealEstateSave) => void;
  onClose: () => void;
  saving?: boolean;
  initialSheet?: 'country' | 'date' | null;
  /** dev gallery: show the local errors at once */
  showErrors?: boolean;
};

export function RealEstateForm(p: RealEstateFormProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const init = p.initial;
  const editing = init.id !== null;
  const [name, setName] = useState(init.name);
  const [country, setCountry] = useState<string | null>(init.country);
  const [currency, setCurrency] = useState<TradeCurrency>(init.currency);
  const [value, setValue] = useState(init.valueText);
  const [date, setDate] = useState<string>(init.valuedOn ?? p.today);
  const input: RealEstateInput = { ...init, name, country, currency, valueText: editing ? '' : value, valuedOn: editing ? null : date };
  const [errors, setErrors] = useState<RealEstateErrors>(() => (p.showErrors ? validateRealEstate(input, p.today) : {}));
  const [sheet, setSheet] = useState<'country' | 'date' | 'currency' | null>(p.initialSheet ?? null);
  const [ask, setAsk] = useState(false);
  const nameRef = useRef<ComponentRef<typeof TextInput>>(null);
  const valueRef = useRef<ComponentRef<typeof TextInput>>(null);
  const dirty = name !== init.name || country !== init.country || currency !== init.currency || value !== init.valueText;
  const [reason, setReason] = useState(p.reason ?? null);
  const reasonField: keyof RealEstateErrors | 'currency' | null = !reason ? null
    : reason === 'real_estate.currency' ? 'currency' : reason === 'real_estate.date' ? 'date'
    : reason === 'real_estate.value_required' ? 'value' : 'name';
  const reasonText = reason ? (t(`RE.reason.${reason}` as StringKey) || t('RE.reason.other')) : null;
  const msg = (e: FieldError | undefined, k: keyof RealEstateErrors): string | undefined => {
    if (e) return t(e === 'required' ? (`RE.err.${k}` as StringKey) : (`FORM.err.${e}` as StringKey));
    return reasonField === k && reasonText ? reasonText : undefined;
  };
  const clear = (k: keyof RealEstateErrors | 'currency') => { setReason(null); if (k !== 'currency' && errors[k]) setErrors((e) => ({ ...e, [k]: undefined })); };

  const save = () => {
    const e = validateRealEstate(input, p.today);
    // editing: a new estimate is optional, but when a value is typed it must be valid
    if (editing && value.trim()) Object.assign(e, validateValuation(value, date, currency, p.today));
    setErrors(e);
    const f = firstOf(RE_ORDER, e);
    if (f === 'name') { nameRef.current?.focus(); return; }
    if (f === 'value') { valueRef.current?.focus(); return; }
    if (f === 'date') { setSheet('date'); return; }
    p.onSave({ kind: editing ? 'edit' : 'create', input, valuation: value.trim() ? { valueText: value, date } : null });
  };
  const close = () => (dirty ? setAsk(true) : p.onClose());
  const sym = SYMBOL[currency];
  const ctry = countryByIso(country);
  const valueField = (
    <DecimalField ref={valueRef} label={t('RE.value')} value={value} decimals={exponent(currency)} error={msg(errors.value, 'value')} suffix={sym}
      onChange={(v) => { setValue(v); clear('value'); }} />
  );
  const dateField = (
    <PickField label={t('RE.date')} icon="calendar" error={msg(errors.date, 'date')}
      value={date === p.today ? `${t('TR.today')}, ${fmtDay(date, t.lang)}` : fmtDay(date, t.lang)} onPress={() => setSheet('date')} />
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <FormHeader title={t(editing ? 'RE.titleEdit' : 'RE.title')} onClose={close} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: M, paddingTop: 8, paddingBottom: 24 }}>
        <Input ref={nameRef} label={t('RE.name')} value={name} placeholder={t('RE.namePh')} maxLength={80} error={msg(errors.name, 'name')}
          onChangeText={(v) => { setName(v); clear('name'); }} />
        <View style={{ marginTop: FM.fieldGap }}>
          <PickField label={t('RE.country')} icon="search" value={ctry ? ctry[t.lang] : null} placeholder={t('RE.countryPh')}
            onPress={() => setSheet('country')} />
        </View>
        <View style={{ marginTop: FM.fieldGap }}>
          <PickField label={t('RE.currency')} icon="banknote" value={currencyLabel(currency, t)}
            error={reasonField === 'currency' && reasonText ? reasonText : undefined}
            onPress={editing ? undefined : () => setSheet('currency')} />
          {editing ? <Txt v="caption" tone="secondary" style={{ marginTop: 4 }}>{t('RE.currencyLocked')}</Txt> : null}
        </View>
        {editing ? (
          <>
            {p.current?.value ? (
              <Card style={{ marginTop: 24 }}>
                <Txt v="caption" tone="secondary">{t('RE.latest')}</Txt>
                <Txt spec={{ size: 17, lineHeight: 24, weight: 600, tabular: true }} style={{ marginTop: 4 }}>{formatAmount(p.current.value.m, p.current.value.c, t.lang)}</Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  {p.current.valued_on ? <Txt v="caption" tone="secondary">{t('B10.valuedOn', { date: fmtDay(p.current.valued_on, t.lang) })}</Txt> : null}
                  {p.current.stale ? <WarningTag label={t('B10.stale')} /> : null}
                </View>
              </Card>
            ) : null}
            <Txt v="bodyStrong" weight={600} accessibilityRole="header" style={{ marginTop: 32 }}>{t('RE.newEstimate')}</Txt>
            <Txt v="caption" tone="secondary" style={{ marginTop: 4 }}>{t('RE.newEstimateHint')}</Txt>
          </>
        ) : null}
        {/* one field per row: the date with "Aujourd'hui, …" does not fit half a 360 dp row */}
        <View style={{ marginTop: editing ? 12 : FM.fieldGap }}>{valueField}</View>
        <View style={{ marginTop: FM.fieldGap }}>{dateField}</View>
      </ScrollView>
      <FormFooter label={t('TR.save')} loading={p.saving} onPress={save} note={t('FORM.offline')} />
      <CountrySheet open={sheet === 'country'} home={p.homeCountry ?? null} value={country} onClose={() => setSheet(null)}
        onPick={(x) => { setCountry(x); setSheet(null); }} />
      <DateSheet key={date} open={sheet === 'date'} value={date} today={p.today} title={t('RE.date')} onClose={() => setSheet(null)}
        onPick={(d) => { setDate(d); setSheet(null); clear('date'); }} />
      <CurrencySheet open={sheet === 'currency'} value={currency} refCurrency={p.refCurrency} title={t('RE.currency')} onClose={() => setSheet(null)}
        onPick={(x) => { setCurrency(x); setSheet(null); clear('currency'); }} />
      <Dialog open={ask} title={t('TR.discard')} action={t('TR.discardAction')} destructive
        onClose={() => setAsk(false)} onAction={() => { setAsk(false); p.onClose(); }} />
    </View>
  );
}

export function currencyLabel(x: string, t: ReturnType<typeof useT>): string {
  return x === 'XOF' || x === 'XAF' ? `${SYMBOL[x]} (${x})` : `${t(`G4.cur.${x}` as StringKey)} (${SYMBOL[x]})`;
}

/** Tall sheet: search pill, suggestions (the user's country, then the F CFA zone), then all countries. */
function CountrySheet({ open, home, value, onClose, onPick }: { open: boolean; home: string | null; value: string | null; onClose: () => void; onPick: (iso: string) => void }) {
  const { c } = useTheme();
  const t = useT();
  const [q, setQ] = useState('');
  const list = useMemo<Country[]>(() => (q.trim() ? searchCountries(q, t.lang) : [...suggestions(home, 5), ...byName(t.lang)]), [q, home, t.lang]);
  return (
    <Sheet open={open} onClose={onClose} title={t('RE.country')} size="tall">
      <Input label={t('RE.country')} value={q} onChangeText={setQ} leadingIcon="search" placeholder={t('RE.countrySearch')} autoCorrect={false} />
      <View style={{ marginTop: 8, paddingBottom: 24 }}>
        {list.length ? list.slice(0, 60).map((x, i) => (
          <Pressable key={`${x.iso2}-${i}`} onPress={() => onPick(x.iso2)} accessibilityRole="button" accessibilityState={{ selected: x.iso2 === value }}
            accessibilityLabel={x[t.lang]}
            style={({ pressed }) => ({ minHeight: 52, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: c.border.hairline, opacity: pressed ? 0.7 : 1 })}>
            <Txt v="body" weight={x.iso2 === value ? 600 : 400} color={x.iso2 === value ? c.brand.text : undefined}>{x[t.lang]}</Txt>
          </Pressable>
        )) : <Txt v="body" tone="secondary" style={{ paddingVertical: 16 }}>{t('RE.noCountry')}</Txt>}
      </View>
    </Sheet>
  );
}
