/**
 * Dev gallery for S4 P4 real estate (B8.3). Query: v=new|filled|edit|stale|errors|rejected|country|date, + GalleryFrame overrides.
 */
import { useLocalSearchParams } from 'expo-router';
import { RealEstateForm, type RealEstateCurrent } from '../../screens/placements/RealEstateForm';
import type { RealEstateInput } from '../../lib/holdings';

const noop = () => {};
const NEW: RealEstateInput = { id: null, rowVersion: null, name: '', country: 'CI', currency: 'XOF', valueText: '', valuedOn: null };
const EDIT: RealEstateInput = { id: '00000000-0000-4000-b810-0000000000e2', rowVersion: 1, name: 'Terrain Bingerville', country: 'CI', currency: 'XOF', valueText: '', valuedOn: null };

function initial(v: string): RealEstateInput {
  if (v === 'filled') return { ...NEW, name: 'Appartement Cocody', valueText: '45000000', valuedOn: '2026-09-14' };
  if (v === 'edit' || v === 'stale') return EDIT;
  if (v === 'rejected') return { ...EDIT, name: 'Terrain Bingerville', currency: 'EUR' };
  return NEW;
}
function current(v: string): RealEstateCurrent | null {
  if (v === 'edit') return { value: { m: 45000000, c: 'XOF' }, valued_on: '2026-09-14', stale: false };
  if (v === 'stale' || v === 'rejected') return { value: { m: 12000000, c: 'XOF' }, valued_on: '2026-02-03', stale: true };
  return null;
}

export default function RealEstateGallery() {
  const q = useLocalSearchParams<{ v?: string }>();
  const v = q.v ?? 'new';
  return (
    <RealEstateForm initial={initial(v)} current={current(v)} reason={v === 'rejected' ? 'real_estate.currency' : null} today="2026-12-01" refCurrency="XOF"
      homeCountry="CI" onSave={noop} onClose={noop} showErrors={v === 'errors'}
      initialSheet={v === 'country' ? 'country' : v === 'date' ? 'date' : null} />
  );
}
