/**
 * B18 budget form (blocks/b18-form.md, D3 "Créer un budget" → this sub-page):
 *  - header: C12 sub-page with `x` (asks C10 "Abandonner la saisie ?" only when
 *    something changed) + small title "Nouveau budget" / "Modifier le budget";
 *  - fields (C2, one column): Catégorie (row → C9 sheet of the top-level
 *    spending categories without a budget) · Montant par mois (digits, the
 *    currency as suffix) + "Déjà dépensé en {mois} : …";
 *  - pinned C1 primary "Enregistrer" + one caption line about offline saving;
 *  - edit: destructive text "Supprimer le budget" → C10 dialog.
 * Required missing: the button stays enabled; on tap the first invalid field
 * shows its C2 error (no shake). Pure view: data in props.
 */
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { Button, CategoryBadge, Dialog, IconButton, Input, Sheet, SheetOption, Txt, useTk } from '../../ui';
import { useT } from '../../i18n';
import { formatAmount } from '../../lib/format';
import { exponent } from '../../lib/money';
import { groupDigits, parseAmount } from '../../lib/budgets';
import type { Tree } from '../../lib/categories';

const M = T.layout.screenMargin;
const IN = T.component.input;

export type BudgetFormProps = {
  mode: 'new' | 'edit';
  tree: Tree;
  /** Categories that can be chosen (budgetableRoots). */
  options: string[];
  initialCategory: string | null;
  /** Minor units. */
  initialAmount: number | null;
  /** Spent this month per top-level category (minor units). */
  spentNow: Map<string, number>;
  monthLabel: string;
  currency: string;
  hidden: boolean;
  saving?: boolean;
  onSave: (categoryId: string, amountMinor: number) => void;
  onDelete?: () => void;
  onClose: () => void;
};

export function BudgetForm(p: BudgetFormProps) {
  const { c, scheme } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const tk = useTk();
  const unit = 10 ** exponent(p.currency);
  const [cat, setCat] = useState<string | null>(p.initialCategory);
  const [text, setText] = useState(p.initialAmount ? groupDigits(String(Math.round(p.initialAmount / unit))) : '');
  const [picking, setPicking] = useState(false);
  const [errors, setErrors] = useState<{ cat?: string; amount?: string }>({});
  const [ask, setAsk] = useState<'discard' | 'delete' | null>(null);
  const amountRef = useRef<ComponentRef<typeof TextInput>>(null);
  const dirty = cat !== p.initialCategory || (parseAmount(text) ?? 0) * unit !== (p.initialAmount ?? 0);
  const suffix = p.currency === 'XOF' || p.currency === 'XAF' ? 'F CFA' : p.currency === 'EUR' ? '€' : '$';
  const close = () => (dirty ? setAsk('discard') : p.onClose());
  const save = () => {
    const amount = parseAmount(text);
    const e = { cat: cat ? undefined : t('BF.errCategory'), amount: amount ? undefined : t('BF.errAmount') };
    setErrors(e);
    if (e.cat) { setPicking(true); return; }
    if (e.amount) { amountRef.current?.focus(); return; }
    p.onSave(cat as string, (amount as number) * unit);
  };
  const spent = cat ? p.spentNow.get(cat) ?? 0 : 0;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ minHeight: T.component.navigation.header.height, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}>
        <View style={{ width: 48, alignItems: 'center' }}><IconButton icon="x" ghost onPress={close} a11yLabel={t('BF.close')} /></View>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Txt spec={T.component.navigation.header.smallTitle} align="center" accessibilityRole="header">{p.mode === 'new' ? t('BF.new') : t('BF.edit')}</Txt>
        </View>
        <View style={{ width: 48 }} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: M, paddingTop: 20, paddingBottom: 24 }}>
        <View style={{ gap: IN.label.gap }}>
          <Txt spec={IN.label} tone="secondary">{t('BF.category')}</Txt>
          <Pressable accessibilityRole="button" accessibilityLabel={`${t('BF.category')}, ${cat ? p.tree.name(cat) : t('BF.pick')}${errors.cat ? `, ${errors.cat}` : ''}`}
            onPress={() => setPicking(true)}
            style={{ minHeight: IN.height, borderRadius: IN.radius, backgroundColor: tk(IN.fill),
              borderWidth: errors.cat ? IN.focus.width : scheme === 'light' ? 1 : 0, borderColor: errors.cat ? c.loss : 'rgba(0,0,0,0.10)',
              flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 }}>
            {cat ? <CategoryBadge category={p.tree.badge(cat)} size="small" /> : null}
            <Txt v="body" tone={cat ? 'primary' : 'secondary'} style={{ flex: 1 }} numberOfLines={1}>{cat ? p.tree.name(cat) : t('BF.pick')}</Txt>
            {p.mode === 'new' || p.options.length > 1 ? <Txt v="body" weight={600} color={c.brand.text}>{cat ? t('BF.change') : ''}</Txt> : null}
          </Pressable>
          {errors.cat ? <Txt v="caption" color={c.loss} accessibilityLiveRegion="polite">{errors.cat}</Txt> : null}
        </View>
        <View style={{ marginTop: 16 }}>
          <AmountField ref={amountRef} label={t('BF.amount')} value={text} suffix={suffix} error={errors.amount}
            help={cat ? t('BF.spentNow', { month: p.monthLabel, amount: formatAmount(spent, p.currency, t.lang, { hidden: p.hidden }) }) : t('BF.amountHelp')}
            onChange={(v) => { setText(groupDigits(v)); if (errors.amount) setErrors((e) => ({ ...e, amount: undefined })); }} />
        </View>
        {p.onDelete ? (
          <View style={{ marginTop: 24, alignItems: 'flex-start' }}>
            <Button variant="destructiveText" label={t('BF.delete')} onPress={() => setAsk('delete')} />
          </View>
        ) : null}
      </ScrollView>
      <View style={{ paddingHorizontal: M, paddingTop: 12, paddingBottom: insets.bottom + 12, borderTopWidth: 1, borderTopColor: c.border.hairline, backgroundColor: c.bg }}>
        <Button label={t('BF.save')} block loading={p.saving} onPress={save} />
        <Txt spec={{ size: 12, lineHeight: 16, weight: 400 }} tone="secondary" align="center" style={{ marginTop: 8 }}>{t('BF.offline')}</Txt>
      </View>
      <Sheet open={picking} onClose={() => setPicking(false)} title={t('BF.category')} size="tall">
        {p.options.length ? p.options.map((id) => (
          <View key={id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <CategoryBadge category={p.tree.badge(id)} size="small" />
            <View style={{ flex: 1 }}>
              <SheetOption label={p.tree.name(id) ?? id} selected={cat === id}
                onPress={() => { setCat(id); setPicking(false); setErrors((e) => ({ ...e, cat: undefined })); }} />
            </View>
          </View>
        )) : <Txt v="body" tone="secondary" style={{ paddingVertical: 24 }}>{t('BF.none')}</Txt>}
      </Sheet>
      <Dialog open={ask === 'discard'} title={t('BF.discard')} action={t('BF.discardAction')} destructive
        onClose={() => setAsk(null)} onAction={() => { setAsk(null); p.onClose(); }} />
      <Dialog open={ask === 'delete'} destructive action={t('BF.delete')}
        title={t('BF.deleteTitle', { name: cat ? p.tree.name(cat) ?? '' : '' })} text={t('BF.deleteText')}
        onClose={() => setAsk(null)} onAction={() => { setAsk(null); p.onDelete?.(); }} />
    </View>
  );
}

/** C2 field with digits only and the currency as a trailing suffix. */
function AmountField({ label, value, suffix, error, help, onChange, ref }: {
  label: string; value: string; suffix: string; error?: string; help: string; onChange: (v: string) => void;
  ref?: React.Ref<ComponentRef<typeof TextInput>>;
}) {
  const { c } = useTheme();
  return (
    <View>
      <Input ref={ref} label={label} value={value} onChangeText={onChange} keyboardType="number-pad" inputMode="numeric"
        placeholder="0" error={error} help={help} maxLength={17} accessibilityLabel={`${label}, ${suffix}`} />
      <View pointerEvents="none" style={{ position: 'absolute', right: IN.paddingX, top: IN.label.lineHeight + IN.label.gap, height: IN.height, justifyContent: 'center' }}>
        <Txt v="body" color={c.text.secondary}>{suffix}</Txt>
      </View>
    </View>
  );
}
