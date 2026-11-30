/**
 * A4 category change (B22 §5, C9):
 *  - CategoryPicker: tall C9 sheet, C2 search pill, one section title per
 *    top-level category (C9 13/18), C9 option rows (selected = orange + check),
 *    sub-categories indented; single choice → applies and closes.
 *  - ApplySimilarSheet: short C9 sheet "Appliquer aux N opérations similaires ?",
 *    text, 3 C6 preview rows + "et N de plus", C16 checkbox (checked by default),
 *    stacked primary / secondary buttons pinned in the footer.
 */
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../../theme';
import { Button, CategoryBadge, Checkbox, Input, Sheet, SheetOption, Txt } from '../../ui';
import { useT } from '../../i18n';
import { normText, type Tree } from '../../lib/categories';
import type { TxRow } from '../../lib/sync';
import { formatAmount, formatDate } from '../../lib/format';


export function CategoryPicker({ open, onClose, tree, selected, onPick, title }: {
  open: boolean; onClose: () => void; tree: Tree; selected: string | null; onPick: (id: string) => void; title?: string;
}) {
  const t = useT();
  const [q, setQ] = useState('');
  const sections = useMemo(() => {
    const f = normText(q).trim();
    return tree.roots().map((r) => {
      const kids = tree.children(r.id);
      const opts = [{ id: r.id, label: kids.length ? t('A4.all', { name: r.name }) : r.name, sub: false, match: r.name },
        ...kids.map((k) => ({ id: k.id, label: k.name, sub: true, match: `${r.name} ${k.name}` }))];
      return { root: r, opts: f ? opts.filter((o) => normText(o.match).includes(f)) : opts };
    }).filter((s) => s.opts.length);
  }, [tree, q, t]);
  return (
    <Sheet open={open} onClose={() => { setQ(''); onClose(); }} title={title ?? t('A4.title')} size="tall">
      <View style={{ paddingTop: 4, paddingBottom: 8 }}>
        <Input variant="search" value={q} onChangeText={setQ} placeholder={t('A4.search')} accessibilityLabel={t('A4.search')} />
      </View>
      {sections.length ? sections.map((s) => (
        <View key={s.root.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, marginBottom: 4 }}>
            <CategoryBadge category={s.root.badge} size="small" />
            <Txt spec={{ size: 13, lineHeight: 18, weight: 600 }} tone="secondary" accessibilityRole="header">{s.root.name}</Txt>
          </View>
          {s.opts.map((o) => (
            <View key={o.id} style={{ paddingLeft: o.sub ? 32 : 0 }}>
              <SheetOption label={o.label} selected={o.id === selected} onPress={() => { setQ(''); onPick(o.id); }} />
            </View>
          ))}
        </View>
      )) : <Txt v="body" tone="secondary" style={{ paddingVertical: 24 }}>{t('A4.none')}</Txt>}
    </Sheet>
  );
}

export function ApplySimilarSheet({ open, onClose, label, oldName, newName, count, sample, tree, tz, hidden, makeRule, onMakeRule, onApply, onOnly }: {
  open: boolean; onClose: () => void; label: string; oldName: string; newName: string; count: number; sample: TxRow[];
  tree: Tree; tz: string; hidden: boolean; makeRule: boolean; onMakeRule: (v: boolean) => void; onApply: () => void; onOnly: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const one = count === 1;
  const footer = (
    <View style={{ gap: 12 }}>
      <Button label={one ? t('B22.apply1') : t('B22.apply', { n: count })} onPress={onApply} block />
      <Button label={t('B22.only')} variant="secondary" onPress={onOnly} block />
    </View>
  );
  const textBefore = one ? t('B22.applyText1', { label, old: oldName }) : t('B22.applyText', { label, old: oldName });
  return (
    <Sheet open={open} onClose={onClose} title={one ? t('B22.applyTitle1') : t('B22.applyTitle', { n: count })} footer={footer}>
      <Txt v="body">{textBefore}<Txt v="body" weight={600}>{newName}</Txt>.</Txt>
      <View style={{ marginTop: 12 }}>
        {sample.map((r, i) => {
          const credit = r.cdt_dbt_ind === 'CRDT';
          const amt = formatAmount(credit ? r.amount_minor : -r.amount_minor, r.currency, t.lang, { row: true, signed: credit, hidden });
          const old = tree.name(r.category_id) ?? t('category.uncategorised');
          const sub = `${formatDate(new Date(r.booking_ts), tz, t.lang)} · ${old}`;
          return (
            <View key={r.id} accessible accessibilityLabel={`${r.cp_name || r.label}, ${sub}, ${amt}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: c.border.hairline }}>
              <CategoryBadge category={tree.badge(r.category_id)} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt v="body" numberOfLines={1}>{r.cp_name || r.label}</Txt>
                <Txt v="caption" tone="secondary" numberOfLines={1}>{sub}</Txt>
              </View>
              <Txt v="amountRow" tone={credit ? 'gain' : 'primary'}>{amt}</Txt>
            </View>
          );
        })}
        {count > sample.length ? <Txt v="caption" tone="secondary" style={{ marginTop: 4 }}>{t('B22.more', { n: count - sample.length })}</Txt> : null}
      </View>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: makeRule }} onPress={() => onMakeRule(!makeRule)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 12 }}>
        <Checkbox on={makeRule} />
        <Txt v="body" style={{ flex: 1 }}>{t('B22.makeRule')}</Txt>
      </Pressable>
    </Sheet>
  );
}
