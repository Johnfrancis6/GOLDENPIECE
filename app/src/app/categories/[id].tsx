/** D4 route /categories/<id>: B22 category screen with its sheets (menu, names, rules, delete). */
import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/app';
import { useT } from '../../i18n';
import { Dialog, useToast } from '../../ui';
import type { Node, Rule } from '../../lib/categories';
import { useCategoryData } from '../../state/categories';
import { ActionSheet, CategoryScreen, NameSheet, RuleSheet } from '../../screens/categories/Categories';

type Open =
  | { kind: 'menu'; node: Node }
  | { kind: 'name'; node: Node | null; parent: string | null; icon: boolean; nameOnly?: boolean }
  | { kind: 'rule'; rule: Rule | null }
  | { kind: 'delete'; node: Node; n: number; target: string }
  | null;

export default function CategoryRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { amountsHidden } = useApp();
  const t = useT();
  const toast = useToast();
  const { data, store } = useCategoryData();
  const [open, setOpen] = useState<Open>(null);
  const tree = data.tree;
  const node = tree.node(id);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/categories'));
  const close = () => setOpen(null);

  const askDelete = async (n: Node) => {
    if (!store) return;
    const count = await store.countOps(tree.family(n.id));
    setOpen({ kind: 'delete', node: n, n: count, target: tree.name(n.parent ?? 'other') ?? '' });
  };
  const menuFor = (n: Node) => [
    { label: t('B22.rename'), onPress: () => setOpen({ kind: 'name', node: n, parent: n.parent, icon: false, nameOnly: true }) },
    ...(!n.parent ? [{ label: t('B22.changeIcon'), onPress: () => setOpen({ kind: 'name', node: n, parent: null, icon: true }) }] : []),
    { label: t('B22.delete'), destructive: true, onPress: () => void askDelete(n) },
  ];

  return (
    <>
      <CategoryScreen data={data} id={id} hidden={amountsHidden} onBack={back}
        onMenu={node?.isUser ? () => setOpen({ kind: 'menu', node }) : undefined}
        onSub={(s) => setOpen({ kind: 'menu', node: s })}
        onAddSub={() => setOpen({ kind: 'name', node: null, parent: id, icon: false })}
        onRule={(r) => setOpen({ kind: 'rule', rule: r })}
        onAddRule={() => setOpen({ kind: 'rule', rule: null })} />
      <ActionSheet open={open?.kind === 'menu'} title={open?.kind === 'menu' ? open.node.name : ''} onClose={close}
        actions={open?.kind === 'menu' ? menuFor(open.node) : []} />
      <NameSheet open={open?.kind === 'name'}
        title={open?.kind === 'name' ? (open.node ? (open.icon ? t('B22.changeIcon') : t('B22.rename')) : open.parent ? t('B22.newSub') : t('B22.newCat')) : ''}
        initial={open?.kind === 'name' ? open.node?.name ?? '' : ''} withBadge={open?.kind === 'name' && open.icon}
        initialBadge={open?.kind === 'name' ? open.node?.badge ?? null : null} onClose={close}
        onSave={(name, badge) => {
          if (open?.kind !== 'name' || !store) return;
          const o = open;
          close();
          const keepBadge = o.node && !o.parent ? o.node.badge : null;
          void store.upsertCategory({ id: o.node?.id, parent_id: o.parent, name, badge: o.icon ? badge : keepBadge })
            .then(() => toast.show({ text: t('B22.saved') }));
        }} />
      <RuleSheet open={open?.kind === 'rule'} rule={open?.kind === 'rule' ? open.rule : null} tree={tree} defaultCategory={id} onClose={close}
        onSave={(pattern, cat) => {
          if (open?.kind !== 'rule' || !store) return;
          const r = open.rule;
          close();
          void store.upsertRule({ id: r?.id, pattern, category_id: cat, field: r?.field, type: r?.type }).then(() => toast.show({ text: t('B22.saved') }));
        }}
        onDelete={() => {
          if (open?.kind !== 'rule' || !open.rule || !store) return;
          const rid = open.rule.id;
          close();
          void store.deleteRule(rid).then(() => toast.show({ text: t('B22.ruleDeleted') }));
        }} />
      <Dialog open={open?.kind === 'delete'} destructive action={t('B22.delete')}
        title={open?.kind === 'delete' ? t('B22.deleteTitle', { name: open.node.name }) : ''}
        text={open?.kind === 'delete' ? (open.n ? t('B22.deleteText', { n: open.n, target: open.target }) : t('B22.deleteText0')) : ''}
        onClose={close}
        onAction={() => {
          if (open?.kind !== 'delete' || !store) return;
          const n = open.node;
          close();
          void store.deleteCategory(n.id, tree).then(() => {
            toast.show({ text: t('B22.deleted') });
            if (n.id === id) back();
          });
        }} />
    </>
  );
}
