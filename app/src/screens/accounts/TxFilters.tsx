/**
 * B17 search + filters (delegated D10, composed): C2 search pill, one
 * scrolling row of C13 chips (Entrées / Sorties single toggles, then
 * Période / Catégorie / Montant opening a C10 sheet), "Tout effacer".
 */
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { T } from '../../theme';
import { Button, Chip, Input, Sheet, SheetOption } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { NONE, activeFilterCount, type AmountBand, type Period, type TxFilters } from '../../lib/txlist';
import categories from '../../data/categories.json';

const M = T.layout.screenMargin;
const PERIODS: Period[] = ['all', '7d', '30d', '3m', '12m'];
const AMOUNTS: AmountBand[] = ['all', 'lt10k', '10k_100k', 'gt100k'];
const TOPS = (categories as { id: string; parent: string | null; fr: string; en: string }[]).filter((c) => !c.parent);

type Open = null | 'period' | 'category' | 'amount';

export function TxFilterBar({ f, onChange }: { f: TxFilters; onChange: (f: TxFilters) => void }) {
  const t = useT();
  const [open, setOpen] = useState<Open>(null);
  const [cats, setCats] = useState<string[]>([]);
  const set = (p: Partial<TxFilters>) => onChange({ ...f, ...p });
  const nCats = f.categories?.length ?? 0;
  const catLabel = nCats === 0 ? t('A2.chip.category')
    : nCats === 1 ? (f.categories![0] === NONE ? t('category.uncategorised') : TOPS.find((c) => c.id === f.categories![0])?.[t.lang] ?? '')
    : t('A2.chip.categories', { n: nCats });
  return (
    <View>
      <View style={{ paddingHorizontal: M }}>
        <Input variant="search" value={f.q ?? ''} onChangeText={(q) => set({ q })} placeholder={t('A2.search')} accessibilityLabel={t('A2.search')}
          autoCorrect={false} returnKeyType="search" />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: M, gap: T.component.chip.gap, paddingVertical: 12, alignItems: 'center' }}>
        <Chip label={t('A2.chip.in')} multi selected={f.direction === 'in'} onPress={() => set({ direction: f.direction === 'in' ? 'all' : 'in' })} />
        <Chip label={t('A2.chip.out')} multi selected={f.direction === 'out'} onPress={() => set({ direction: f.direction === 'out' ? 'all' : 'out' })} />
        <Chip label={f.period && f.period !== 'all' ? t(`A2.period.${f.period}` as StringKey) : t('A2.chip.period')} menu
          selected={!!f.period && f.period !== 'all'} onPress={() => setOpen('period')} />
        <Chip label={catLabel} menu selected={nCats > 0} onPress={() => { setCats(f.categories ?? []); setOpen('category'); }} />
        <Chip label={f.amount && f.amount !== 'all' ? t(`A2.amount.${f.amount}` as StringKey) : t('A2.chip.amount')} menu
          selected={!!f.amount && f.amount !== 'all'} onPress={() => setOpen('amount')} />
        {activeFilterCount(f) > 0 ? (
          <Button variant="text" size="small" label={t('A2.clear')} onPress={() => onChange({ accountId: f.accountId, q: f.q })} />
        ) : null}
      </ScrollView>

      <Sheet open={open === 'period'} onClose={() => setOpen(null)} title={t('A2.chip.period')}>
        {PERIODS.map((p) => (
          <SheetOption key={p} label={t(`A2.period.${p}` as StringKey)} selected={(f.period ?? 'all') === p}
            onPress={() => { set({ period: p }); setOpen(null); }} />
        ))}
      </Sheet>
      <Sheet open={open === 'amount'} onClose={() => setOpen(null)} title={t('A2.chip.amount')}>
        {AMOUNTS.map((a) => (
          <SheetOption key={a} label={t(`A2.amount.${a}` as StringKey)} selected={(f.amount ?? 'all') === a}
            onPress={() => { set({ amount: a }); setOpen(null); }} />
        ))}
      </Sheet>
      <Sheet open={open === 'category'} onClose={() => setOpen(null)} title={t('A2.chip.category')} size="tall"
        footer={<Button label={t('A2.apply')} onPress={() => { set({ categories: cats }); setOpen(null); }} />}>
        {[...TOPS.map((c) => ({ id: c.id, name: c[t.lang] })), { id: NONE, name: t('category.uncategorised') }].map((c) => {
          const on = cats.includes(c.id);
          return <SheetOption key={c.id} label={c.name} selected={on}
            onPress={() => setCats(on ? cats.filter((x) => x !== c.id) : [...cats, c.id])} />;
        })}
      </Sheet>
    </View>
  );
}
