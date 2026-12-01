/**
 * B22 Catégories et règles (D4, validated choices A, A, A):
 *  - CategoryList: C12 sub-page header, large title, ONE list card of C6 rows
 *    (C21 badge 40 + name + "3 sous-catégories · 4 règles"), last row
 *    "+ Créer une catégorie".
 *  - CategoryScreen: header back + `ellipsis` menu (user categories), hero
 *    (badge 56 + name 26/34 + "118 000 F ce mois · 69 opérations"), sections
 *    "Sous-catégories" and "Règles" (rule sentences, "Proposée par l'IA" chip).
 *  - Sheets (C9) for names / icon, rules, sub-category actions; C10 delete confirm.
 */
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { Button, CategoryBadge, Icon, IconButton, Input, ListCard, ListRow, Sheet, SheetOption, SkeletonRow, Tag, TopBar, Txt } from '../../ui';
import { useT } from '../../i18n';
import { BADGE_KEYS, normText, type Node, type Rule, type Tree } from '../../lib/categories';
import type { MonthStat } from '../../lib/catstore';
import { formatAmount } from '../../lib/format';

const M = T.layout.screenMargin;

export type CatData = { tree: Tree; rules: Rule[]; stats: Map<string, MonthStat>; currency: string; loaded: boolean };

function familyRules(tree: Tree, rules: Rule[], id: string): Rule[] {
  const fam = new Set(tree.family(id));
  return rules.filter((r) => fam.has(r.category_id));
}

function sumStats(tree: Tree, stats: Map<string, MonthStat>, id: string): MonthStat {
  return tree.family(id).reduce<MonthStat>((a, k) => {
    const s = stats.get(k);
    return s ? { ops: a.ops + s.ops, spentMinor: a.spentMinor + s.spentMinor } : a;
  }, { ops: 0, spentMinor: 0 });
}

function AddRow({ label, onPress, compact }: { label: string; onPress: () => void; compact?: boolean }) {
  const { c } = useTheme();
  const plus = <Icon name="plus" size={20} color={c.brand.text} />;
  return (
    <ListRow title={label} titleColor={c.brand.text} titleWeight={600} onPress={onPress}
      leading={compact ? plus : <View style={{ width: 40, alignItems: 'center' }}>{plus}</View>} />
  );
}

function Page({ title, onBack, right, children }: { title?: string; onBack: () => void; right?: ReactNode; children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={onBack} title={title} right={right} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: M, paddingBottom: insets.bottom + 40 }}>{children}</ScrollView>
    </View>
  );
}

// ── D4 list ─────────────────────────────────────────────────────────────────
export function CategoryList({ data, onBack, onOpen, onCreate }: { data: CatData; onBack: () => void; onOpen: (id: string) => void; onCreate: () => void }) {
  const t = useT();
  const roots = data.tree.roots();
  return (
    <Page onBack={onBack}>
      <Txt v="titleScreen" accessibilityRole="header" style={{ marginTop: 4, marginBottom: 16 }}>{t('B22.title')}</Txt>
      {!data.loaded ? (
        <ListCard>{[0, 1, 2, 3, 4].map((i) => <SkeletonRow key={i} value={false} />)}</ListCard>
      ) : (
        <ListCard>
          {[...roots.map((n) => {
            const subs = data.tree.children(n.id).length;
            const r = familyRules(data.tree, data.rules, n.id).length;
            const summary = [subs === 0 ? t('B22.noSub') : t(subs === 1 ? 'B22.subs1' : 'B22.subs', { n: subs }),
              r ? t(r === 1 ? 'B22.rules1' : 'B22.rules', { n: r }) : null].filter(Boolean).join(' · ');
            return <ListRow key={n.id} title={n.name} subtitle={summary} onPress={() => onOpen(n.id)} a11yLabel={`${n.name}, ${summary}`}
              leading={<CategoryBadge category={n.badge} />} />;
          }), <AddRow key="+" label={t('B22.createCat')} onPress={onCreate} />]}
        </ListCard>
      )}
    </Page>
  );
}

// ── category screen ─────────────────────────────────────────────────────────
export type CategoryScreenProps = {
  data: CatData; id: string; hidden: boolean; onBack: () => void;
  onMenu?: () => void; onSub: (n: Node) => void; onAddSub: () => void; onRule: (r: Rule) => void; onAddRule: () => void;
};

export function CategoryScreen(p: CategoryScreenProps) {
  const t = useT();
  const n = p.data.tree.node(p.id);
  if (!n) return <Page onBack={p.onBack}>{null}</Page>;
  const st = sumStats(p.data.tree, p.data.stats, n.id);
  const amount = formatAmount(st.spentMinor, p.data.currency, t.lang, { row: true, hidden: p.hidden });
  const month = t(st.ops === 1 ? 'B22.month1' : 'B22.month', { amount, n: st.ops });
  const subs = p.data.tree.children(n.id);
  const rules = familyRules(p.data.tree, p.data.rules, n.id);
  const userRules = rules.filter((r) => r.source === 'user');
  return (
    <Page onBack={p.onBack} right={p.onMenu ? <IconButton icon="ellipsis" ghost onPress={p.onMenu} a11yLabel={t('B22.menu')} /> : null}>
      <View accessible accessibilityLabel={`${n.name}, ${month}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 4 }}>
        <CategoryBadge category={n.badge} size="large" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt spec={{ size: 26, lineHeight: 34, weight: 600 }} accessibilityRole="header">{n.name}</Txt>
          <Txt v="caption" tone="secondary">{month}</Txt>
        </View>
      </View>
      {!n.parent ? (
        <>
          <Section title={t('B22.sections.subs')} />
          <ListCard inset="none">
            {[...subs.map((s) => {
              const ops = sumStats(p.data.tree, p.data.stats, s.id).ops;
              const sub = t(ops === 1 ? 'B22.ops1' : 'B22.ops', { n: ops });
              return <ListRow key={s.id} title={s.name} subtitle={sub} a11yLabel={`${s.name}, ${sub}`} onPress={s.isUser ? () => p.onSub(s) : undefined} />;
            }), <AddRow key="+" compact label={t('B22.addSub')} onPress={p.onAddSub} />]}
          </ListCard>
        </>
      ) : null}
      <Section title={t('B22.sections.rules')} />
      <ListCard inset="none">
        {[...rules.map((r) => <RuleRow key={r.id} r={r} tree={p.data.tree} onPress={() => p.onRule(r)} />),
          <AddRow key="+" compact label={t('B22.addRule')} onPress={p.onAddRule} />]}
      </ListCard>
      {!userRules.length ? <Txt v="caption" tone="secondary" style={{ marginTop: 8, marginHorizontal: 4 }}>{t('B22.noRule')}</Txt> : null}
    </Page>
  );
}

function Section({ title }: { title: string }) {
  return <Txt v="titleSection" accessibilityRole="header" style={{ marginTop: 24, marginBottom: 12 }}>{title}</Txt>;
}

/** B22 §4 sentence: body 15/22, category name SemiBold, pattern in capitals; AI chip only for `ai`. */
export function RuleRow({ r, tree, onPress }: { r: Rule; tree: Tree; onPress: () => void }) {
  const { scheme } = useTheme();
  const t = useT();
  const cat = tree.name(r.category_id) ?? '';
  const before = t('B22.ruleBefore', { text: r.pattern });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${before}${cat}${r.source === 'ai' ? `, ${t('B22.aiChip')}` : ''}`} accessibilityHint={t('A3.change')}
      onPress={onPress} style={({ pressed }) => ({ paddingHorizontal: 16, paddingVertical: 14, gap: 8,
        backgroundColor: pressed ? T.component.listRow.pressed[scheme] : 'transparent' })}>
      <Txt v="body">{before}<Txt v="body" weight={600}>{cat}</Txt></Txt>
      {r.source === 'ai' ? <View style={{ flexDirection: 'row' }}><Tag label={t('B22.aiChip')} /></View> : null}
    </Pressable>
  );
}

// ── sheets ──────────────────────────────────────────────────────────────────
/** Name (+ icon/colour for a top-level user category). */
export function NameSheet({ open, title, initial, withBadge, initialBadge, onClose, onSave }: {
  open: boolean; title: string; initial: string; withBadge: boolean; initialBadge: string | null; onClose: () => void; onSave: (name: string, badge: string | null) => void;
}) {
  const t = useT();
  const [name, setName] = useState(initial);
  const [badge, setBadge] = useState<string | null>(initialBadge ?? (withBadge ? 'Autres' : null));
  const [seen, setSeen] = useState(open);
  // reopening resets the fields (state adjusted during render, no effect)
  if (open !== seen) { setSeen(open); if (open) { setName(initial); setBadge(initialBadge ?? (withBadge ? 'Autres' : null)); } }
  const ok = name.trim().length > 0 && name.trim().length <= 40;
  return (
    <Sheet open={open} onClose={onClose} title={title}
      footer={<Button label={t('B22.save')} block disabled={!ok} onPress={() => onSave(name.trim(), withBadge ? badge : null)} />}>
      <Input onSheet label={t('B22.name')} value={name} onChangeText={setName} maxLength={40} autoFocus={!withBadge} />
      {withBadge ? <BadgePicker value={badge} onChange={setBadge} /> : null}
    </Sheet>
  );
}

/** Icon and colour = one of the 12 validated C21 badges (no new value). */
export function BadgePicker({ value, onChange }: { value: string | null; onChange: (k: string) => void }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <View style={{ marginTop: 16 }}>
      <Txt spec={{ size: 13, lineHeight: 18, weight: 600 }} tone="secondary" style={{ marginBottom: 8 }}>{t('B22.icon')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {BADGE_KEYS.map((k) => (
          <Pressable key={k} accessibilityRole="radio" accessibilityLabel={k} accessibilityState={{ selected: value === k }} onPress={() => onChange(k)}
            style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', borderWidth: 2,
              borderColor: value === k ? c.brand.text : 'transparent' }}>
            <CategoryBadge category={k} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** Rule sheet (B22 §4): field "Le libellé contient", category choice (a step inside the sheet), delete, save. */
export function RuleSheet({ open, rule, tree, defaultCategory, onClose, onSave, onDelete }: {
  open: boolean; rule: Rule | null; tree: Tree; defaultCategory: string; onClose: () => void;
  onSave: (pattern: string, categoryId: string) => void; onDelete: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const [pattern, setPattern] = useState('');
  const [cat, setCat] = useState(defaultCategory);
  const [picking, setPicking] = useState(false);
  const [seen, setSeen] = useState(false);
  if (open !== seen) { setSeen(open); if (open) { setPattern(rule?.pattern ?? ''); setCat(rule?.category_id ?? defaultCategory); setPicking(false); } }
  const ok = normText(pattern).trim().length >= 2;
  if (picking) {
    return (
      <Sheet open={open} onClose={onClose} title={t('B22.ruleCategory')} size="tall">
        {tree.roots().map((r) => (
          <View key={r.id}>
            <SheetOption label={r.name} selected={cat === r.id} onPress={() => { setCat(r.id); setPicking(false); }} />
            {tree.children(r.id).map((k) => (
              <View key={k.id} style={{ paddingLeft: 32 }}>
                <SheetOption label={k.name} selected={cat === k.id} onPress={() => { setCat(k.id); setPicking(false); }} />
              </View>
            ))}
          </View>
        ))}
      </Sheet>
    );
  }
  return (
    <Sheet open={open} onClose={onClose} title={t('B22.ruleSheet')}
      footer={<Button label={t('B22.save')} block disabled={!ok} onPress={() => onSave(pattern, cat)} />}>
      <Input onSheet label={t('B22.ruleField')} value={pattern} onChangeText={setPattern} autoCapitalize="characters" maxLength={60} />
      <Txt spec={{ size: 13, lineHeight: 18, weight: 600 }} tone="secondary" style={{ marginTop: 16, marginBottom: 4 }}>{t('B22.ruleCategory')}</Txt>
      <Pressable accessibilityRole="button" accessibilityLabel={`${t('B22.ruleCategory')} ${tree.name(cat)}, ${t('A3.change')}`} onPress={() => setPicking(true)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
        <CategoryBadge category={tree.badge(cat)} />
        <Txt v="body" style={{ flex: 1 }}>{tree.name(cat)}</Txt>
        <Txt v="body" weight={600} color={c.brand.text}>{t('A3.change')}</Txt>
      </Pressable>
      {rule ? <View style={{ marginTop: 8, alignItems: 'flex-start' }}><Button label={t('B22.deleteRule')} variant="destructiveText" onPress={onDelete} /></View> : null}
    </Sheet>
  );
}

/** Short action sheet (sub-category tap, header menu): rename, change icon, delete. */
export function ActionSheet({ open, title, actions, onClose }: {
  open: boolean; title: string; actions: { label: string; destructive?: boolean; onPress: () => void }[]; onClose: () => void;
}) {
  const { c, scheme } = useTheme();
  const red = scheme === 'dark' ? T.component.button.destructiveText.dark : c.loss;
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {actions.map((a) => (
        <Pressable key={a.label} accessibilityRole="button" onPress={a.onPress} style={{ minHeight: 48, justifyContent: 'center' }}>
          <Txt v="body" color={a.destructive ? red : undefined}>{a.label}</Txt>
        </Pressable>
      ))}
    </Sheet>
  );
}
