/**
 * Dev gallery for S4 P5 debt (B8.3). Query: v=new|edit|errors|end|rejected, + GalleryFrame overrides.
 */
import { useLocalSearchParams } from 'expo-router';
import { DebtForm } from '../../screens/placements/DebtForm';
import type { DebtInput } from '../../lib/holdings';

const noop = () => {};
const NEW: DebtInput = { id: null, rowVersion: null, name: '', lender: '', currency: 'XOF', balanceText: '', rateText: '', paymentText: '', start: null, end: null, principalMinor: null };
const EDIT: DebtInput = {
  id: '00000000-0000-4000-b810-0000000000d1', rowVersion: 1, name: 'Prêt immobilier', lender: 'Banque Lagune', currency: 'XOF',
  balanceText: '18400000', rateText: '6,5', paymentText: '85000', start: '2022-01-15', end: '2041-01-15', principalMinor: 25000000,
};

export default function DebtGallery() {
  const q = useLocalSearchParams<{ v?: string }>();
  const v = q.v ?? 'new';
  const init = v === 'edit' || v === 'end' || v === 'rejected' ? EDIT : v === 'errors' ? { ...NEW, rateText: '150', start: '2024-05-01', end: '2023-01-01' } : NEW;
  return (
    <DebtForm initial={init} reason={v === 'rejected' ? 'conflict' : null} today="2026-12-01" refCurrency="XOF" onSave={noop} onClose={noop}
      showErrors={v === 'errors'} initialSheet={v === 'end' ? 'end' : null} />
  );
}
