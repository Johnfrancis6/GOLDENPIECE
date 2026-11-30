/**
 * Dev gallery for the B18 budget form (B7.5), fixture data only, for the 360 × 800 screenshots.
 * Query: v=new|edit + hidden=1 + GalleryFrame overrides (errors, sheet and dialog are opened by the script).
 */
import { useGalleryParams } from '../../dev/GalleryFrame';
import { useT } from '../../i18n';
import { Tree } from '../../lib/categories';
import { budgetableRoots, type BudgetDef } from '../../lib/budgets';
import { BudgetForm } from '../../screens/spending/BudgetForm';

const noop = () => {};
const DEFS: BudgetDef[] = [
  { id: 'b1', category_id: 'groceries', amount: 130_000, row_version: 1, pending: 0 },
  { id: 'b2', category_id: 'restaurant', amount: 25_000, row_version: 1, pending: 0 },
];
const SPENT = new Map([['groceries', 118_000], ['restaurant', 28_000], ['transport', 62_000], ['housing', 200_000]]);

export default function BudgetGallery() {
  const q = useGalleryParams() as ReturnType<typeof useGalleryParams> & { hidden?: string };
  const t = useT();
  const tree = new Tree(t.lang);
  const edit = q.v === 'edit';
  const cur = edit ? DEFS[0] : null;
  return (
    <BudgetForm mode={edit ? 'edit' : 'new'} tree={tree} options={budgetableRoots(tree, DEFS, cur?.category_id)}
      initialCategory={cur?.category_id ?? null} initialAmount={cur?.amount ?? null} spentNow={SPENT}
      monthLabel={t.lang === 'fr' ? 'novembre' : 'November'} currency="XOF" hidden={q.hidden === '1'}
      onSave={noop} onClose={noop} onDelete={edit ? noop : undefined} />
  );
}
