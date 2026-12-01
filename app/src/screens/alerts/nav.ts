/** Where an alert opens (S6 §1): B13 / B14 screen, the budgets section, or Risque. */
import { router } from 'expo-router';
import { targetOf, type AlertItem } from '../../lib/alerts';

export function openAlert(a: Pick<AlertItem, 'id' | 'kind' | 'band' | 'score' | 'status'>) {
  const tg = targetOf(a);
  if (tg.kind === 'budget') return router.navigate({ pathname: '/spending', params: { section: 'budgets' } });
  if (tg.kind === 'concentration') return router.navigate({ pathname: '/placements', params: { section: 'risk' } });
  if (tg.kind === 'none') return;
  router.push({ pathname: '/alert/[id]', params: { id: a.id } });
}
