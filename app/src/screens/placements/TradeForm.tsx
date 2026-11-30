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
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { Button, Chip, Dialog, Icon, IconButton, Input, Sheet, SheetOption, Txt, useLargeFont, useTk } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { formatAmount, formatDate, type Lang } from '../../lib/format';
import { exponent } from '../../lib/money';
import { classKey, qtyText, type Position } from '../../lib/portfolio';
import {
  QTY_DECIMALS, TRADE_CURRENCIES, cleanDecimal, firstError, parseDecimal, priceCurrency, toMinor, tradeTotal, validateTrade,
  type Instrument, type Side, type TradeCurrency, type TradeErrors, type TradeInput,
} from '../../lib/trade';

const M = T.layout.screenMargin;
const IN = T.component.input;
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

const SYMBOL: Record<string, string> = { XOF: 'F CFA', XAF: 'F CFA', EUR: '€', USD: '$' };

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
      <View style={{ minHeight: T.component.navigation.header.height, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}>
        <View style={{ width: 48, alignItems: 'center' }}><IconButton icon="x" ghost onPress={close} a11yLabel={t('TR.close')} /></View>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Txt spec={T.component.navigation.header.smallTitle} align="center" accessibilityRole="header">{t('TR.title')}</Txt>
        </View>
        <View style={{ width: 48 }} />
      </View>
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
      <View style={{ paddingHorizontal: M, paddingTop: 12, paddingBottom: insets.bottom + 12, borderTopWidth: 1, borderTopColor: c.border.hairline, backgroundColor: c.bg }}>
        <Button label={t('TR.save')} block loading={p.saving} onPress={save} />
        <Txt spec={{ size: FM.footer.note.size, lineHeight: FM.footer.note.lineHeight, weight: 400 }} tone="secondary" align="center" style={{ marginTop: 8 }}>{t('TR.offline')}</Txt>
      </View>
      <SearchSheet open={sheet === 'search'} onClose={() => setSheet(null)} onSearch={p.onSearch}
        onPick={(x) => { setInstrument(x); setCurPick(null); setSheet(null); clear('instrument'); }} />
      <DateSheet key={date} open={sheet === 'date'} value={date} today={p.today} onClose={() => setSheet(null)}
        onPick={(d) => { setDate(d); setSheet(null); clear('date'); }} />
      <Sheet open={sheet === 'currency'} title={t('TR.currency')} onClose={() => setSheet(null)}>
        {TRADE_CURRENCIES.filter((x) => x !== 'XAF' || p.refCurrency === 'XAF').map((x) => (
          <SheetOption key={x} label={x === 'XOF' || x === 'XAF' ? `${SYMBOL[x]} (${x})` : `${t(`G4.cur.${x}` as StringKey)} (${SYMBOL[x]})`} selected={currency === x}
            onPress={() => { setCurPick(x); setSheet(null); clear('price'); }} />
        ))}
      </Sheet>
      <Dialog open={ask} title={t('TR.discard')} action={t('TR.discardAction')} destructive
        onClose={() => setAsk(false)} onAction={() => { setAsk(false); p.onClose(); }} />
    </View>
  );
}

function fmtDay(d: string, lang: Lang): string {
  return formatDate(new Date(d + 'T12:00:00Z'), 'UTC', lang, true);
}

/** C2 field look for a value chosen elsewhere (sheet): label, filled row with a leading icon, error under it. */
function PickField({ label, icon, value, placeholder, sub, error, onPress }: {
  label: string; icon: 'search' | 'calendar'; value: string | null; placeholder?: string; sub?: string | null; error?: string; onPress: () => void;
}) {
  const { c, scheme } = useTheme();
  const tk = useTk();
  return (
    <View style={{ gap: IN.label.gap }}>
      <Txt spec={IN.label} tone="secondary">{label}</Txt>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value ?? placeholder ?? ''}${sub ? `, ${sub}` : ''}${error ? `, ${error}` : ''}`}
        onPress={onPress}
        style={{ minHeight: IN.height, borderRadius: IN.radius, backgroundColor: tk(IN.fill), paddingVertical: 8,
          borderWidth: error ? IN.focus.width : scheme === 'light' ? 1 : 0, borderColor: error ? c.loss : 'rgba(0,0,0,0.10)',
          flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 }}>
        <Icon name={icon} size={20} color={c.text.secondary} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt v="body" tone={value ? 'primary' : 'secondary'} numberOfLines={1}>{value ?? placeholder}</Txt>
          {sub ? <Txt v="caption" tone="secondary" numberOfLines={1}>{sub}</Txt> : null}
        </View>
        <Icon name="chevron-down" size={18} color={c.text.secondary} />
      </Pressable>
      {error ? <Txt v="caption" color={c.loss} accessibilityLiveRegion="polite">{error}</Txt> : null}
    </View>
  );
}

/** C2 decimal field ("," or "."), optional currency suffix (tappable when the currency can change). */
function DecimalField({ label, value, decimals, error, suffix, onSuffix, suffixA11y, onChange, ref }: {
  label: string; value: string; decimals: number; error?: string; suffix?: string; onSuffix?: () => void; suffixA11y?: string;
  onChange: (v: string) => void; ref?: React.Ref<ComponentRef<typeof TextInput>>;
}) {
  const { c } = useTheme();
  return (
    <View>
      <Input ref={ref} label={label} value={value} onChangeText={(v) => onChange(cleanDecimal(v, decimals))} keyboardType="decimal-pad" inputMode="decimal"
        placeholder="0" error={error} maxLength={24} accessibilityLabel={suffix ? `${label}, ${suffix}` : label} />
      {suffix ? (
        <Pressable disabled={!onSuffix} onPress={onSuffix} accessibilityRole={onSuffix ? 'button' : undefined} accessibilityLabel={suffixA11y} hitSlop={8}
          style={{ position: 'absolute', right: 4, top: IN.label.lineHeight + IN.label.gap, height: IN.height, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Txt v="body" color={onSuffix ? c.brand.text : c.text.secondary} weight={onSuffix ? 600 : 400}>{suffix}</Txt>
          {onSuffix ? <Icon name="chevron-down" size={14} color={c.brand.text} /> : null}
        </Pressable>
      ) : null}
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

// ── C9 date sheet (month grid) ─────────────────────────────────────────────
const WD_FR = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const WD_EN = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthGrid(y: number, m: number): (string | null)[] {
  const first = new Date(Date.UTC(y, m, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const out: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) out.push(`${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  while (out.length % 7) out.push(null);
  return out;
}

function DateSheet({ open, value, today, onClose, onPick }: { open: boolean; value: string; today: string; onClose: () => void; onPick: (d: string) => void }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const [ym, setYm] = useState<[number, number]>(() => [Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1]);
  const grid = useMemo(() => monthGrid(ym[0], ym[1]), [ym]);
  const shift = (d: number) => setYm(([y, m]) => { const n = m + d; return [y + Math.floor(n / 12), ((n % 12) + 12) % 12]; });
  const atToday = `${ym[0]}-${String(ym[1] + 1).padStart(2, '0')}` >= today.slice(0, 7);
  const sel = T.component.chip.selected[scheme];
  const wd = t.lang === 'fr' ? WD_FR : WD_EN;
  return (
    <Sheet open={open} onClose={onClose} title={t('TR.date')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
        <IconButton icon="chevron-left" a11yLabel={t('TR.prevMonth')} onPress={() => shift(-1)} />
        <Txt v="body" weight={600} align="center" style={{ flex: 1 }}>{`${(t.lang === 'fr' ? MONTHS_FR : MONTHS_EN)[ym[1]]} ${ym[0]}`}</Txt>
        <IconButton icon="chevron-right" a11yLabel={t('TR.nextMonth')} onPress={() => shift(1)} disabled={atToday} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        {wd.map((x, i) => <Txt key={i} v="caption" tone="secondary" align="center" style={{ flex: 1 }}>{x}</Txt>)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingBottom: 16 }}>
        {grid.map((d, i) => {
          const future = !!d && d > today;
          const on = d === value;
          return (
            <View key={i} style={{ width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 2 }}>
              {d ? (
                <Pressable disabled={future} onPress={() => onPick(d)} accessibilityRole="button" accessibilityState={{ selected: on, disabled: future }}
                  accessibilityLabel={fmtDay(d, t.lang)}
                  style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: on ? sel.fill : 'transparent', borderWidth: d === today && !on ? 1 : 0, borderColor: c.border.control }}>
                  <Txt v="body" weight={on ? 600 : 400} color={on ? sel.text : future ? c.text.disabled : undefined}>{String(Number(d.slice(8)))}</Txt>
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}
