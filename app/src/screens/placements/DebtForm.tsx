/**
 * S4 P5 debt (B8.3, blocks/b18-form.md, S4 §3): C12 sub-page with `x` (C10
 * "Abandonner la saisie ?" when something was typed); fields Nom · Prêteur
 * (facultatif) · Reste dû (currency suffix, tap to change) · Taux % +
 * Mensualité (one row at 100 %) · Début + Fin (C9 date sheets, optional, end
 * may be in the future). Pinned "Enregistrer" + offline caption. Saved with
 * `upsert_debt` (B4) through the outbox. Pure view.
 */
import { useRef, useState, type ComponentRef } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { Dialog, Input, Txt, useLargeFont } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { exponent } from '../../lib/money';
import { DEBT_ORDER, RATE_DECIMALS, firstOf, validateDebt, type DebtErrors, type DebtInput, type FieldError } from '../../lib/holdings';
import type { TradeCurrency } from '../../lib/trade';
import { CurrencySheet, DateSheet, DecimalField, FormFooter, FormHeader, PickField, SYMBOL, fmtDay } from './FormPieces';

const M = T.layout.screenMargin;
const FM = T.block.form;

export type DebtFormProps = {
  initial: DebtInput;
  reason?: string | null;
  today: string;
  refCurrency: string;
  onSave: (x: DebtInput) => void;
  onClose: () => void;
  saving?: boolean;
  initialSheet?: 'start' | 'end' | null;
  showErrors?: boolean;
};

export function DebtForm(p: DebtFormProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const large = useLargeFont();
  const init = p.initial;
  const editing = init.id !== null;
  const [name, setName] = useState(init.name);
  const [lender, setLender] = useState(init.lender);
  const [currency, setCurrency] = useState<TradeCurrency>(init.currency);
  const [balance, setBalance] = useState(init.balanceText);
  const [rate, setRate] = useState(init.rateText);
  const [payment, setPayment] = useState(init.paymentText);
  const [start, setStart] = useState<string | null>(init.start);
  const [end, setEnd] = useState<string | null>(init.end);
  const input: DebtInput = { ...init, name, lender, currency, balanceText: balance, rateText: rate, paymentText: payment, start, end };
  const [errors, setErrors] = useState<DebtErrors>(() => (p.showErrors ? validateDebt(input, p.today) : {}));
  const [sheet, setSheet] = useState<'start' | 'end' | 'currency' | null>(p.initialSheet ?? null);
  const [ask, setAsk] = useState(false);
  const nameRef = useRef<ComponentRef<typeof TextInput>>(null);
  const lenderRef = useRef<ComponentRef<typeof TextInput>>(null);
  const balanceRef = useRef<ComponentRef<typeof TextInput>>(null);
  const rateRef = useRef<ComponentRef<typeof TextInput>>(null);
  const paymentRef = useRef<ComponentRef<typeof TextInput>>(null);
  const dirty = name !== init.name || lender !== init.lender || currency !== init.currency || balance !== init.balanceText
    || rate !== init.rateText || payment !== init.paymentText || start !== init.start || end !== init.end;
  const [reason, setReason] = useState(p.reason ?? null);
  const reasonText = reason ? (t(`DB.reason.${reason}` as StringKey) || t('DB.reason.other')) : null;
  const msg = (k: keyof DebtErrors): string | undefined => {
    const e: FieldError | undefined = errors[k];
    if (e) return t(e === 'required' ? (`DB.err.${k}` as StringKey) : (`FORM.err.${e}` as StringKey));
    return k === 'name' && reasonText ? reasonText : undefined;
  };
  const clear = (k: keyof DebtErrors) => { setReason(null); if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined })); };
  const save = () => {
    const e = validateDebt(input, p.today);
    setErrors(e);
    const f = firstOf(DEBT_ORDER, e);
    if (f === 'start' || f === 'end') { setSheet(f); return; }
    const r = { name: nameRef, lender: lenderRef, balance: balanceRef, rate: rateRef, payment: paymentRef }[f ?? 'name'];
    if (f) { r.current?.focus(); return; }
    p.onSave(input);
  };
  const close = () => (dirty ? setAsk(true) : p.onClose());
  const dec = exponent(currency);
  const sym = SYMBOL[currency];
  const rateField = (
    <DecimalField ref={rateRef} label={t('DB.rate')} value={rate} decimals={RATE_DECIMALS} error={msg('rate')} suffix="%"
      onChange={(v) => { setRate(v); clear('rate'); }} />
  );
  const payField = (
    <DecimalField ref={paymentRef} label={t('DB.payment')} value={payment} decimals={dec} error={msg('payment')} suffix={sym}
      onChange={(v) => { setPayment(v); clear('payment'); }} />
  );
  const startField = (
    <PickField label={t('DB.start')} icon="calendar" error={msg('start')} value={start ? fmtDay(start, t.lang) : null} placeholder={t('DB.noDate')}
      onPress={() => setSheet('start')} />
  );
  const endField = (
    <PickField label={t('DB.end')} icon="calendar" error={msg('end')} value={end ? fmtDay(end, t.lang) : null} placeholder={t('DB.noDate')}
      onPress={() => setSheet('end')} />
  );
  const pair = (a: React.ReactNode, b: React.ReactNode) => (!large ? (
    <View style={{ flexDirection: 'row', gap: FM.pairGap, marginTop: FM.fieldGap }}>
      <View style={{ flex: 1 }}>{a}</View>
      <View style={{ flex: 1 }}>{b}</View>
    </View>
  ) : (
    <>
      <View style={{ marginTop: FM.fieldGap }}>{a}</View>
      <View style={{ marginTop: FM.fieldGap }}>{b}</View>
    </>
  ));
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <FormHeader title={t(editing ? 'DB.titleEdit' : 'DB.title')} onClose={close} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: M, paddingTop: 8, paddingBottom: 24 }}>
        <Input ref={nameRef} label={t('DB.name')} value={name} placeholder={t('DB.namePh')} maxLength={80} error={msg('name')}
          onChangeText={(v) => { setName(v); clear('name'); }} />
        <View style={{ marginTop: FM.fieldGap }}>
          <Input ref={lenderRef} label={t('DB.lender')} value={lender} placeholder={t('DB.lenderPh')} maxLength={80} error={msg('lender')}
            onChangeText={(v) => { setLender(v); clear('lender'); }} />
        </View>
        <View style={{ marginTop: FM.fieldGap }}>
          <DecimalField ref={balanceRef} label={t('DB.balance')} value={balance} decimals={dec} error={msg('balance')} suffix={sym}
            onSuffix={() => setSheet('currency')} suffixA11y={`${t('DB.currency')}, ${sym}`}
            onChange={(v) => { setBalance(v); clear('balance'); }} />
        </View>
        {pair(rateField, payField)}
        {/* dates one per row: a date does not fit half a 360 dp row */}
        <View style={{ marginTop: FM.fieldGap }}>{startField}</View>
        <View style={{ marginTop: FM.fieldGap }}>{endField}</View>
        <Txt v="caption" tone="secondary" style={{ marginTop: 8 }}>{t('DB.hint')}</Txt>
      </ScrollView>
      <FormFooter label={t('TR.save')} loading={p.saving} onPress={save} note={t('FORM.offline')} />
      <DateSheet key={`s${start}`} open={sheet === 'start'} value={start ?? p.today} today={p.today} title={t('DB.start')}
        onClear={start ? () => { setStart(null); setSheet(null); clear('start'); } : undefined}
        onClose={() => setSheet(null)} onPick={(d) => { setStart(d); setSheet(null); clear('start'); clear('end'); }} />
      <DateSheet key={`e${end}`} open={sheet === 'end'} value={end ?? start ?? p.today} today={p.today} max={null} title={t('DB.end')}
        onClear={end ? () => { setEnd(null); setSheet(null); clear('end'); } : undefined}
        onClose={() => setSheet(null)} onPick={(d) => { setEnd(d); setSheet(null); clear('end'); }} />
      <CurrencySheet open={sheet === 'currency'} value={currency} refCurrency={p.refCurrency} title={t('DB.currency')} onClose={() => setSheet(null)}
        onPick={(x) => { setCurrency(x); setSheet(null); }} />
      <Dialog open={ask} title={t('TR.discard')} action={t('TR.discardAction')} destructive
        onClose={() => setAsk(false)} onAction={() => { setAsk(false); p.onClose(); }} />
    </View>
  );
}
