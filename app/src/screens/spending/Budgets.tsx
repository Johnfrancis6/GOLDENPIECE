/**
 * S5 Budgets section (D3, screens/s5-spending.md §2) with B6 D3 rows
 * (blocks/b6-budget-ring.md §3-§7):
 *  - hero "Reste sur vos budgets" + "{spent} dépensés sur {planned} prévus."
 *    (over all budgets: "Dépassé de {x}" in the B6 over colour);
 *  - one C7 card of rows: C21 badge 40 · name + status line · C17 row ring 52,
 *    highest percentage first; tap → B18 budget form;
 *  - C1 secondary large "+ Créer un budget";
 *  - no budget: C19 piggy bank + primary "Créer un budget"; loading: C18 rows.
 * Pure view: data in props.
 */
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { T, useTheme } from '../../theme';
import { Button, CategoryBadge, EmptyState, ListCard, Ring, SkeletonBar, SkeletonRow, Tag, Txt, useLargeFont } from '../../ui';
import { useT } from '../../i18n';
import { formatAmount, formatAmountShort } from '../../lib/format';
import type { BudgetView } from '../../lib/budgets';
import type { Tree } from '../../lib/categories';
import { SplitAmount } from './Pieces';

const B1 = T.block.networthHeader;
const OVER = T.block.budgetRing.statusLine.over;
const ROW = T.component.listRow;

export type BudgetsProps = {
  view: BudgetView | null;
  pendingIds?: Set<string>;
  tree: Tree;
  currency: string;
  hidden: boolean;
  onCreate: () => void;
  onOpen: (id: string) => void;
};

export function useOverColour(): string {
  const { scheme } = useTheme();
  return OVER[scheme];
}

/** B6 §3 status line text: "Reste {left}" / "Dépassé de {−left}"; hidden: "Reste ••• F" / "Dépassé". */
export function statusText(left: number, currency: string, lang: 'fr' | 'en', hidden: boolean, t: ReturnType<typeof useT>): string {
  if (left < 0) return hidden ? t('B6.overHidden') : t('B6.over', { amount: short(-left, currency, lang) });
  return t('B6.left', { amount: hidden ? formatAmount(0, currency, lang, { row: true, hidden: true }) : short(left, currency, lang) });
}
const short = (m: number, currency: string, lang: 'fr' | 'en') =>
  (Math.abs(m) >= 10_000_000 ? formatAmountShort(m, currency, lang) : formatAmount(m, currency, lang, { row: true }));

export function BudgetsSection(p: BudgetsProps) {
  const t = useT();
  const large = useLargeFont();
  const over = useOverColour();
  if (!p.view) return <BudgetsSkeleton />;
  const v = p.view;
  if (!v.rows.length) {
    return <EmptyState illustration="piggy" title={t('S5.budgets.create')} text={t('S5.budgets.empty')}
      action={{ label: t('S5.budgets.create'), icon: 'plus', onPress: p.onCreate }} />;
  }
  const money = (m: number) => formatAmount(m, p.currency, t.lang, { row: true, hidden: p.hidden });
  const full = formatAmount(Math.abs(v.left), p.currency, t.lang, { hidden: p.hidden });
  const heroAmount = !p.hidden && full.length > (large ? 11 : 16) ? formatAmountShort(Math.abs(v.left), p.currency, t.lang) : full;
  const sub = t('S5.budgets.sub', { spent: money(v.spent), planned: money(v.budgeted) });
  return (
    <View>
      <View accessible accessibilityLabel={`${t('S5.budgets.hero')}, ${v.left < 0 ? t('B6.over', { amount: p.hidden ? '•••' : full }) : p.hidden ? '•••' : full}, ${sub}`}>
        <Txt spec={B1.label} tone="secondary" accessibilityRole="header">{t('S5.budgets.hero')}</Txt>
        <View style={{ marginTop: 4 }}>
          {v.left < 0 ? (
            <Txt v="amountLarge" color={over} numberOfLines={large ? 2 : 1}>{p.hidden ? t('B6.overHidden') : t('B6.over', { amount: heroAmount })}</Txt>
          ) : <SplitAmount text={heroAmount} kind="hero" large={large} />}
        </View>
        <Txt v="caption" tone="secondary" style={{ marginTop: 2 }}>{sub}</Txt>
      </View>
      <View style={{ marginTop: 24 }}>
        <ListCard>
          {v.rows.map((r, i) => {
            const name = p.tree.name(r.category_id) ?? t('G3.other');
            const status = statusText(r.left, p.currency, t.lang, p.hidden, t);
            const a11y = r.left < 0
              ? t('B6.a11yOver', { name, p: r.pct, amount: p.hidden ? '•••' : formatAmount(-r.left, p.currency, t.lang) })
              : t('B6.a11yLeft', { name, p: r.pct, amount: p.hidden ? '•••' : formatAmount(r.left, p.currency, t.lang) });
            const pending = p.pendingIds?.has(r.id);
            return (
              <BudgetRowView key={r.id} first={i === 0} name={name} badge={p.tree.badge(r.category_id)} pct={r.pct} status={status}
                over={r.left < 0} overColour={over} pending={pending ? t('B6.pending') : undefined}
                a11y={pending ? `${a11y}, ${t('B6.pending')}` : a11y} onPress={() => p.onOpen(r.id)} />
            );
          })}
        </ListCard>
      </View>
      <View style={{ marginTop: 16 }}>
        <Button variant="secondary" size="large" block icon="plus" label={t('S5.budgets.create')} onPress={p.onCreate} />
      </View>
    </View>
  );
}

function BudgetRowView(p: { first: boolean; name: string; badge: string; pct: number; status: string; over: boolean; overColour: string;
  pending?: string; a11y: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <View>
      <PressRow onPress={p.onPress} a11y={p.a11y}>
        <CategoryBadge category={p.badge} size="row" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt v="body" numberOfLines={2}>{p.name}</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Txt v="caption" color={p.over ? p.overColour : c.text.secondary} weight={p.over ? 500 : undefined}>{p.status}</Txt>
            {p.pending ? <Tag label={p.pending} /> : null}
          </View>
        </View>
        <Ring pct={p.pct} size="row" />
      </PressRow>
    </View>
  );
}

function PressRow({ children, onPress, a11y }: { children: ReactNode; onPress: () => void; a11y: string }) {
  const { scheme } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress}
      style={({ pressed }) => ({ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: ROW.paddingX, paddingVertical: 6,
        backgroundColor: pressed ? ROW.pressed[scheme] : 'transparent' })}>
      {children}
    </Pressable>
  );
}

export function BudgetsSkeleton() {
  return (
    <View accessibilityLabel="…">
      <SkeletonBar width={150} height={14} />
      <View style={{ marginTop: 10 }}><SkeletonBar width={200} height={T.component.skeleton.bars.heights.hero} /></View>
      <View style={{ marginTop: 10 }}><SkeletonBar width={240} height={12} /></View>
      <View style={{ marginTop: 24, gap: 8 }}>
        {[0, 1, 2, 3].map((i) => <SkeletonRow key={i} />)}
      </View>
    </View>
  );
}
