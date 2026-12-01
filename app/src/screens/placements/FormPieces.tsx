/**
 * B18 form pieces shared by P3 trade (B8.2), P4 real estate and P5 debt
 * (B8.3): C12 form header with `x`, pinned C1 footer + offline caption, C2
 * pick field (value chosen in a sheet), C2 decimal field with a currency
 * suffix, C9 date sheet (month grid), currency sheet. Pure views.
 */
import { useMemo, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { Button, Icon, IconButton, Input, Sheet, SheetOption, Txt, useTk, type IconName } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { formatDate, type Lang } from '../../lib/format';
import { cleanDecimal, TRADE_CURRENCIES, type TradeCurrency } from '../../lib/trade';

const M = T.layout.screenMargin;
const IN = T.component.input;
const FM = T.block.form;

export const SYMBOL: Record<string, string> = { XOF: 'F CFA', XAF: 'F CFA', EUR: '€', USD: '$' };

/** C12 sub-page header of a form: `x` left, small centred title. */
export function FormHeader({ title, onClose }: { title: string; onClose: () => void }) {
  const t = useT();
  return (
    <View style={{ minHeight: T.component.navigation.header.height, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}>
      <View style={{ width: 48, alignItems: 'center' }}><IconButton icon="x" ghost onPress={onClose} a11yLabel={t('TR.close')} /></View>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <Txt spec={T.component.navigation.header.smallTitle} align="center" accessibilityRole="header">{title}</Txt>
      </View>
      <View style={{ width: 48 }} />
    </View>
  );
}

/** Pinned footer: hairline above, optional secondary text button, C1 primary 52 dp, caption line under it. */
export function FormFooter({ label, onPress, loading, note, secondary }: {
  label: string; onPress: () => void; loading?: boolean; note?: string; secondary?: ReactNode;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingHorizontal: M, paddingTop: 12, paddingBottom: insets.bottom + 12, borderTopWidth: 1, borderTopColor: c.border.hairline, backgroundColor: c.bg }}>
      {secondary}
      <Button label={label} block loading={loading} onPress={onPress} />
      {note ? <Txt spec={{ size: FM.footer.note.size, lineHeight: FM.footer.note.lineHeight, weight: 400 }} tone="secondary" align="center" style={{ marginTop: 8 }}>{note}</Txt> : null}
    </View>
  );
}

/** C9 list of the form currencies (XAF only for a XAF user). */
export function CurrencySheet({ open, value, refCurrency, title, onClose, onPick }: {
  open: boolean; value: TradeCurrency; refCurrency: string; title: string; onClose: () => void; onPick: (c: TradeCurrency) => void;
}) {
  const t = useT();
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      {TRADE_CURRENCIES.filter((x) => x !== 'XAF' || refCurrency === 'XAF').map((x) => (
        <SheetOption key={x} label={x === 'XOF' || x === 'XAF' ? `${SYMBOL[x]} (${x})` : `${t(`G4.cur.${x}` as StringKey)} (${SYMBOL[x]})`} selected={value === x}
          onPress={() => onPick(x)} />
      ))}
    </Sheet>
  );
}

export function fmtDay(d: string, lang: Lang): string {
  return formatDate(new Date(d + 'T12:00:00Z'), 'UTC', lang, true);
}

/** C2 field look for a value chosen elsewhere (sheet): label, filled row with a leading icon, error under it. */
export function PickField({ label, icon, value, placeholder, sub, error, onPress }: {
  label: string; icon: IconName; value: string | null; placeholder?: string; sub?: string | null; error?: string; /** undefined = locked (no chevron, not a button) */ onPress?: () => void;
}) {
  const { c, scheme } = useTheme();
  const tk = useTk();
  return (
    <View style={{ gap: IN.label.gap }}>
      <Txt spec={IN.label} tone="secondary">{label}</Txt>
      <Pressable disabled={!onPress} accessibilityRole={onPress ? 'button' : 'text'} accessibilityLabel={`${label}, ${value ?? placeholder ?? ''}${sub ? `, ${sub}` : ''}${error ? `, ${error}` : ''}`}
        onPress={onPress}
        style={{ minHeight: IN.height, borderRadius: IN.radius, backgroundColor: tk(IN.fill), paddingVertical: 8,
          borderWidth: error ? IN.focus.width : scheme === 'light' ? 1 : 0, borderColor: error ? c.loss : 'rgba(0,0,0,0.10)',
          flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 }}>
        <Icon name={icon} size={20} color={c.text.secondary} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt v="body" tone={value ? 'primary' : 'secondary'} numberOfLines={1}>{value ?? placeholder}</Txt>
          {sub ? <Txt v="caption" tone="secondary" numberOfLines={1}>{sub}</Txt> : null}
        </View>
        {onPress ? <Icon name="chevron-down" size={18} color={c.text.secondary} /> : null}
      </Pressable>
      {error ? <Txt v="caption" color={c.loss} accessibilityLiveRegion="polite">{error}</Txt> : null}
    </View>
  );
}

/** C2 decimal field ("," or "."), optional currency suffix (tappable when the currency can change). */
export function DecimalField({ label, value, decimals, error, suffix, onSuffix, suffixA11y, onChange, ref }: {
  label: string; value: string; decimals: number; error?: string; suffix?: string; onSuffix?: () => void; suffixA11y?: string;
  onChange: (v: string) => void; ref?: React.Ref<ComponentRef<typeof TextInput>>;
}) {
  const { c } = useTheme();
  return (
    <Input ref={ref} label={label} value={value} onChangeText={(v) => onChange(cleanDecimal(v, decimals))} keyboardType="decimal-pad" inputMode="decimal"
      placeholder="0" error={error} maxLength={24} accessibilityLabel={suffix ? `${label}, ${suffix}` : label}
      trailing={suffix ? (
        <Pressable disabled={!onSuffix} onPress={onSuffix} accessibilityRole={onSuffix ? 'button' : undefined} accessibilityLabel={suffixA11y} hitSlop={8}
          style={{ marginRight: -8, paddingHorizontal: 8, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Txt v="body" color={onSuffix ? c.brand.text : c.text.secondary} weight={onSuffix ? 600 : 400}>{suffix}</Txt>
          {onSuffix ? <Icon name="chevron-down" size={14} color={c.brand.text} /> : null}
        </Pressable>
      ) : null} />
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

export function DateSheet({ open, value, today, max, title, onClear, onClose, onPick }: {
  open: boolean; value: string; today: string; /** last pickable day; default today, null = no limit */ max?: string | null; title?: string;
  /** optional date: a text button "Sans date" under the grid */ onClear?: () => void;
  onClose: () => void; onPick: (d: string) => void;
}) {
  const last = max === undefined ? today : max;
  const { c, scheme } = useTheme();
  const t = useT();
  const [ym, setYm] = useState<[number, number]>(() => [Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1]);
  const grid = useMemo(() => monthGrid(ym[0], ym[1]), [ym]);
  const shift = (d: number) => setYm(([y, m]) => { const n = m + d; return [y + Math.floor(n / 12), ((n % 12) + 12) % 12]; });
  const atToday = last !== null && `${ym[0]}-${String(ym[1] + 1).padStart(2, '0')}` >= last.slice(0, 7);
  const sel = T.component.chip.selected[scheme];
  const wd = t.lang === 'fr' ? WD_FR : WD_EN;
  return (
    <Sheet open={open} onClose={onClose} title={title ?? t('TR.date')}>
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
          const future = !!d && last !== null && d > last;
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
      {onClear ? <Button variant="text" label={t('FORM.noDate')} onPress={onClear} style={{ alignSelf: 'center', marginBottom: 16 }} /> : null}
    </Sheet>
  );
}
