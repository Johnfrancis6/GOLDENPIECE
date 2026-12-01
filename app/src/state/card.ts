/** O13 card flow state (ARCHITECTURE §6.3 step 7). The full number lives only in
 * `held` (this module), is never logged or put in a route, and is cleared on
 * confirm or when the flow is left. Only bin6 / last4 / brand reach the server. */
import { useCallback, useState } from 'react';
import { router } from 'expo-router';
import { useApp } from './app';
import { useSharedData } from './data';
import { summarise, type Brand } from '../lib/cardscan';
import { NetworkError } from '../lib/sync';

let held: { pan: string; source: 'ocr' | 'manual' } | null = null;
export function holdPan(pan: string, source: 'ocr' | 'manual') { held = { pan, source }; }
export function heldPan(): string | null { return held?.pan ?? null; }
export function clearPan() { held = null; }

export type Bank = { id: string; name: string };
export type SavedCard = { brand: Brand; last4: string; bank: Bank | null; banks_for_country: Bank[] };
/** Result of the last save (no full number): read by O13f and O13d. */
let saved: SavedCard | null = null;
export function lastSaved(): SavedCard | null { return saved; }
export function setLastSaved(s: SavedCard | null) { saved = s; }

/** Leave the flow (back to where it started). Steps after O13a replace each other, so the
 * stack above the entry is O13a (depth 1) plus at most one step (depth 2). */
export function leaveCard(depth: 1 | 2 = 2) {
  clearPan();
  if (router.canDismiss()) router.dismiss(depth);
  else router.replace('/settings');
}

type SaveResp = { bank: Bank | null; brand: Brand; banks_for_country: Bank[] };

export function useSaveCard() {
  const { api } = useApp();
  const d = useSharedData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'offline' | 'error' | null>(null);
  const save = useCallback(async () => {
    if (!held) return;
    const { pan, source } = held;
    const sum = summarise(pan);
    setBusy(true); setError(null);
    try {
      const r = await api.rpc<SaveResp>('save_card', { p_bin6: sum.bin6, p_last4: sum.last4, p_brand: sum.brand, p_source: source }, 1);
      clearPan();
      saved = { brand: r.brand ?? sum.brand, last4: sum.last4, bank: r.bank, banks_for_country: r.banks_for_country ?? [] };
      void d?.refresh();
      router.replace(r.bank ? '/card/done' : '/card/bank');
    } catch (e) {
      setError(e instanceof NetworkError ? 'offline' : 'error');
    } finally { setBusy(false); }
  }, [api, d]);
  return { save, busy, error };
}

export function useSetCardBank() {
  const { api } = useApp();
  const d = useSharedData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'offline' | 'error' | null>(null);
  const pick = useCallback(async (bank: Bank) => {
    setBusy(true); setError(null);
    try {
      const r = await api.rpc<{ ok: boolean; bank: Bank }>('set_card_bank', { p_bank_id: bank.id }, 1);
      if (saved) saved = { ...saved, bank: r.bank };
      void d?.refresh();
      router.replace('/card/done');
    } catch (e) {
      setError(e instanceof NetworkError ? 'offline' : 'error');
    } finally { setBusy(false); }
  }, [api, d]);
  return { pick, busy, error };
}
