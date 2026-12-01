/**
 * S4 P3 add trade (B8.2, blocks/b18-form.md): C12 sub-page with `x` (C10
 * "Abandonner la saisie ?" only when something was typed) + "Nouvelle
 * opération"; C13 chips Achat · Vente; C2 fields Placement (search pill → tall
 * sheet with `search_instruments` results) · Date (calendar → C9 date sheet,
 * default today) · Quantité + Prix unitaire (one row at 100 %, currency suffix,
 * tap to change unless a position fixes it) · Frais (facultatif); live total;
 * pinned "Enregistrer" + offline caption. Sale > held → error on Quantité
 * "Vous détenez 120 titres." (local check). A server refusal reopens the form
 * prefilled with the reason under the field. Pure view.
 */
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { Chip, Dialog, Input, Sheet, Txt, useLargeFont } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { formatAmount } from '../../lib/format';
import { exponent } from '../../lib/money';
import { classKey, qtyText, type Position } from '../../lib/portfolio';
import {
  QTY_DECIMALS, firstError, parseDecimal, priceCurrency, toMinor, tradeTotal, validateTrade,
  type Instrument, type Side, type TradeCurrency, type TradeErrors, type TradeInput,
} from '../../lib/trade';
import { CurrencySheet, DateSheet, DecimalField, FormFooter, FormHeader, PickField, SYMBOL, fmtDay } from './FormPieces';

const M = T.layout.screenMargin;
const FM = T.block.form;

export type Holding = { qty: number; currency: string };
export type TradeFormProps = {
  initial?: Partial<Pick<TradeInput, 'side' | 'date' | 'qtyText' | 'priceText' | 'feesText'>> & { instrument?: Instrument | null; currency?: string };
  /** Server refusal of an earlier try (reason_key of `add_trade`). */
  reason?: string | null;
  today: string;
  refCurrency: string;
  holdingOf: (instrumentId: string) => Holding | null;
  onSearch: (q: string) => Promise<Instrument[]>;
  onSave: (x: TradeInput) => void;
  onClose: () => void;
  saving?: boolean;
  /** dev gallery */
  initialSheet?: 'search' | 'date' | null;
};

export function TradeForm(p: TradeFormProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const large = useLargeFont();
  const init = p.initial ?? {};
  const [side, setSide] = useState<Side>(init.side ?? 'buy');
  const [instrument, setInstrument] = useState<Instrument | null>(init.instrument ?? null);
  const [date, setDate] = useState<string>(init.date ?? p.today);
  const [qty, setQty] = useState(init.qtyText ?? '');
  const [price, setPrice] = useState(init.priceText ?? '');
  const [fees, setFees] = useState(init.feesText ?? '');
  const holding = instrument ? p.holdingOf(instrument.id) : null;
  const locked = !!holding && holding.qty > 0;
  const [curPick, setCurPick] = useState<TradeCurrency | null>(init.currency ? (init.currency as TradeCurrency) : null);
  const currency: TradeCurrency = locked ? priceCurrency(instrument, holding.currency, p.refCurrency) : curPick ?? priceCurrency(instrument, null, p.refCurrency);
  const [errors, setErrors] = useState<TradeErrors>({});
  const [sheet, setSheet] = useState<'search' | 'date' | 'currency' | null>(p.initialSheet ?? null);
  const [ask, setAsk] = useState(false);
  const qtyRef = useRef<ComponentRef<typeof TextInput>>(null);
  const priceRef = useRef<ComponentRef<typeof TextInput>>(null);
  const feesRef = useRef<ComponentRef<typeof TextInput>>(null);
  const held = holding?.qty ?? 0;
  const input: TradeInput = { side, instrument, date, qtyText: qty, priceText: price, feesText: fees, currency, held };
  const dirty = !!instrument !== !!init.instrument || qty !== (init.qtyText ?? '') || price !== (init.priceText ?? '') || fees !== (init.feesText ?? '');
  const dec = exponent(currency);
  const qn = parseDecimal(qty, QTY_DECIMALS);
  const pn = parseDecimal(price, Math.max(dec, 6));
  const fn = fees.trim() ? parseDecimal(fees, dec) : 0;
  const total = tradeTotal(side, qn, pn === null ? null : pn * 10 ** dec, fn === null ? null : toMinor(fn, currency));
  const heldText = instrument ? qtyText({ qty: held, class: instrument.class, instrument_id: instrument.id } as Position, t.lang) : '';
  // the server's reason, shown under its field until the user changes something
  const [reason, setReason] = useState(p.reason ?? null);
  const reasonField = reason === 'trade.sale_exceeds' ? 'qty' : reason === 'trade.currency' ? 'price' : reason === 'trade.instrument' ? 'instrument'
    : reason === 'trade.date' ? 'date' : reason ? 'qty' : null;
  const reasonText = reason ? (t(`TR.reason.${reason}` as StringKey) || t('TR.reason.other')) : null;
  const err = (k: keyof TradeErrors): string | undefined => {
    const e = errors[k];
    if (e) {
      if (e === 'held') return t('TR.held', { n: heldText });
      if (e === 'future') return t('TR.err.future');
      if (e === 'invalid') return t('TR.err.invalid');
      return t(`TR.err.${k === 'fees' ? 'qty' : k}` as StringKey);
    }
    return reasonField === k && reasonText ? reasonText : undefined;
  };
  const clear = (k: keyof TradeErrors) => { setReason(null); if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined })); };
  const save = () => {
    const e = validateTrade(input, p.today);
    setErrors(e);
    const f = firstError(e);
    if (f === 'instrument') { setSheet('search'); return; }
    if (f === 'date') { setSheet('date'); return; }
    if (f === 'qty') { qtyRef.current?.focus(); return; }
    if (f === 'price') { priceRef.current?.focus(); return; }
    if (f === 'fees') { feesRef.current?.focus(); return; }
    p.onSave(input);
  };
  const close = () => (dirty ? setAsk(true) : p.onClose());
  const sym = SYMBOL[currency];
  const pair = !large;
  const qtyField = (
    <DecimalField ref={qtyRef} label={t('TR.qty')} value={qty} decimals={QTY_DECIMALS} error={err('qty')}
      onChange={(v) => { setQty(v); clear('qty'); }} />
  );
  const priceField = (
    <DecimalField ref={priceRef} label={t('TR.price')} value={price} decimals={Math.max(dec, 6)} error={err('price')} suffix={sym}
      onSuffix={locked ? undefined : () => setSheet('currency')} suffixA11y={`${t('TR.currency')}, ${sym}`}
      onChange={(v) => { setPrice(v); clear('price'); }} />
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <FormHeader title={t('TR.title')} onClose={close} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: M, paddingTop: 8, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
          {(['buy', 'sell'] as Side[]).map((s) => (
            <Chip key={s} label={t(s === 'buy' ? 'TR.buy' : 'TR.sell')} selected={side === s} onPress={() => { setSide(s); clear('qty'); }} />
          ))}
        </View>
        <View style={{ marginTop: 20 }}>
          <PickField label={t('TR.instrument')} icon="search" error={err('instrument')}
            value={instrument ? instrument.name : null} placeholder={t('TR.search')}
            sub={instrument ? [t(`B10.class.${classKey(instrument.class)}` as StringKey), instrument.id, held > 0 ? t('TR.held', { n: heldText }).replace(/\.$/, '') : null].filter(Boolean).join(' · ') : null}
            onPress={() => setSheet('search')} />
        </View>
        <View style={{ marginTop: FM.fieldGap }}>
          <PickField label={t('TR.date')} icon="calendar" error={err('date')}
            value={date === p.today ? `${t('TR.today')}, ${fmtDay(date, t.lang)}` : fmtDay(date, t.lang)} onPress={() => setSheet('date')} />
        </View>
        {pair ? (
          <View style={{ flexDirection: 'row', gap: FM.pairGap, marginTop: FM.fieldGap }}>
            <View style={{ flex: 1 }}>{qtyField}</View>
            <View style={{ flex: 1.25 }}>{priceField}</View>
          </View>
        ) : (
          <>
            <View style={{ marginTop: FM.fieldGap }}>{qtyField}</View>
            <View style={{ marginTop: FM.fieldGap }}>{priceField}</View>
          </>
        )}
        {locked ? <Txt v="caption" tone="secondary" style={{ marginTop: 4 }}>{t('TR.currencyLocked')}</Txt> : null}
        <View style={{ marginTop: FM.fieldGap }}>
          <DecimalField ref={feesRef} label={t('TR.fees')} value={fees} decimals={dec} error={err('fees')} suffix={sym}
            onChange={(v) => { setFees(v); clear('fees'); }} />
        </View>
        <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: large ? 'column' : 'row', alignItems: large ? 'flex-start' : 'center', marginTop: 24, gap: 4 }}>
          <Txt spec={T.typography.scale.caption} tone="secondary" style={large ? undefined : { flex: 1 }}>{t(side === 'buy' ? 'TR.totalBuy' : 'TR.totalSell')}</Txt>
          <Txt spec={{ size: 15, lineHeight: 22, weight: 600, tabular: true }}>{total === null ? '—' : formatAmount(total, currency, t.lang)}</Txt>
        </View>
      </ScrollView>
      <FormFooter label={t('TR.save')} loading={p.saving} onPress={save} note={t('TR.offline')} />
      <SearchSheet open={sheet === 'search'} onClose={() => setSheet(null)} onSearch={p.onSearch}
        onPick={(x) => { setInstrument(x); setCurPick(null); setSheet(null); clear('instrument'); }} />
      <DateSheet key={date} open={sheet === 'date'} value={date} today={p.today} onClose={() => setSheet(null)}
        onPick={(d) => { setDate(d); setSheet(null); clear('date'); }} />
      <CurrencySheet open={sheet === 'currency'} value={currency} refCurrency={p.refCurrency} title={t('TR.currency')} onClose={() => setSheet(null)}
        onPick={(x) => { setCurPick(x); setSheet(null); clear('price'); }} />
      <Dialog open={ask} title={t('TR.discard')} action={t('TR.discardAction')} destructive
        onClose={() => setAsk(false)} onAction={() => { setAsk(false); p.onClose(); }} />
    </View>
  );
}

// ── instrument search ──────────────────────────────────────────────────────
function SearchSheet({ open, onClose, onSearch, onPick }: { open: boolean; onClose: () => void; onSearch: (q: string) => Promise<Instrument[]>; onPick: (x: Instrument) => void }) {
  const { c } = useTheme();
  const t = useT();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Instrument[] | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    if (!open) return;
    const n = ++seq.current;
    const id = setTimeout(() => {
      onSearch(q.trim()).then((r) => { if (n === seq.current) { setRes(r); setFailed(false); } })
        .catch(() => { if (n === seq.current) { setRes(null); setFailed(true); } });
    }, q ? 250 : 0);
    return () => clearTimeout(id);
  }, [q, open, onSearch]);
  return (
    <Sheet open={open} onClose={onClose} title={t('TR.search')} size="tall">
      <Input label={t('TR.instrument')} value={q} onChangeText={setQ} leadingIcon="search" placeholder={t('TR.searchHint')} autoCorrect={false} autoCapitalize="none" />
      <View style={{ marginTop: 8, paddingBottom: 24 }}>
        {failed ? <Txt v="body" tone="secondary" style={{ paddingVertical: 16 }}>{t('TR.searchOffline')}</Txt>
          : res && !res.length ? <Txt v="body" tone="secondary" style={{ paddingVertical: 16 }}>{t('TR.noResult')}</Txt>
          : (res ?? []).map((x) => {
            const sub = [t(`B10.class.${classKey(x.class)}` as StringKey), x.class === 'etf' && x.proxy_of ? `${x.id} ≈ ${x.proxy_of}` : x.id].join(' · ');
            return (
              <Pressable key={x.id} onPress={() => onPick(x)} accessibilityRole="button" accessibilityLabel={`${x.name}, ${sub}`}
                style={({ pressed }) => ({ minHeight: 56, paddingVertical: 8, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: c.border.hairline, opacity: pressed ? 0.7 : 1 })}>
                <Txt v="body" numberOfLines={1}>{x.name}</Txt>
                <Txt v="caption" tone="secondary" numberOfLines={1}>{sub}</Txt>
              </Pressable>
            );
          })}
      </View>
    </Sheet>
  );
}
