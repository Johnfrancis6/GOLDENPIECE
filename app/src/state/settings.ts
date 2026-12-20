/**
 * S7 Settings state (B8.7): profile values from `bootstrap` with local
 * overrides until the next refresh; writes go through the outbox
 * (`update_settings {settings}`, last write wins) so they work offline.
 * Devices (B23): `list_devices` / `revoke_device` / `revoke_other_devices`
 * online only. Android channel state for the "Désactivé dans les réglages
 * Android" line.
 */
import { useCallback, useEffect, useState } from 'react';
import { AppState as RNAppState } from 'react-native';
import { useApp } from './app';
import { useSharedData } from './data';
import { getEngine } from './engine';
import { mutedChannels } from './push';
import { ApiError, NetworkError } from '../lib/sync';
import { deviceId } from '../lib/platform/device';
import { uuidv7 } from '../lib/uuid';
import { notifPrefs, type Channel, type Device, type NotifPrefs } from '../lib/settings';

export type Result = 'ok' | 'offline' | 'error';
const resultOf = (e: unknown): Result => (e instanceof NetworkError || /fetch|network/i.test(String((e as Error)?.message)) ? 'offline' : 'error');

type Local = Partial<{ ref_currency: string; data_saver: boolean; hide_amounts_in_push: boolean; notif_prefs: NotifPrefs; lock_delay_s: number; concentration_threshold_pct: number }>;
// kept for the app run: a value set here wins over an older cached bootstrap
let local: Local = {};

export function useSettingsData() {
  const { api, st, patch } = useApp();
  const d = useSharedData();
  const p = d?.boot?.profile;
  const [, bump] = useState(0);
  const [muted, setMuted] = useState<Set<string>>(new Set());

  // channel switches follow Android: re-read at open and when the app comes back from the system settings
  useEffect(() => {
    let live = true;
    const read = () => { void mutedChannels().then((m) => { if (live) setMuted(m); }); };
    read();
    const sub = RNAppState.addEventListener('change', (s) => { if (s === 'active') read(); });
    return () => { live = false; sub.remove(); };
  }, []);

  const save = useCallback(async (settings: Record<string, unknown>) => {
    local = { ...local, ...settings } as Local;
    bump((n) => n + 1);
    const e = await getEngine(api).catch(() => null);
    if (e) { await e.enqueue('update_settings', { settings }).catch(() => {}); void e.replay().catch(() => {}); }
    else await api.rpc('update_settings', { p_client_id: uuidv7(), p_settings: settings }).catch(() => {});
  }, [api]);

  const view = {
    currency: local.ref_currency ?? p?.ref_currency ?? 'XOF',
    dataSaver: local.data_saver ?? p?.data_saver ?? false,
    // "Montants visibles" = amounts shown in push = NOT hide_amounts_in_push (default hidden)
    showAmounts: !(local.hide_amounts_in_push ?? p?.hide_amounts_in_push ?? true),
    notif: notifPrefs(local.notif_prefs ?? p?.notif_prefs),
    lockDelayS: local.lock_delay_s ?? p?.lock_delay_s ?? st.lockDelayS,
    thresholdPct: local.concentration_threshold_pct ?? p?.concentration_threshold_pct ?? null,
    createdAt: p?.created_at ?? null,
    devicesCount: typeof d?.boot?.devices_count === 'number' ? d.boot.devices_count : null,
    timezone: p?.timezone ?? null,
    muted,
  };

  const actions = {
    setCurrency: async (c: string) => { await save({ ref_currency: c }); void d?.refresh(); },
    setDataSaver: (v: boolean) => save({ data_saver: v }),
    setShowAmounts: (v: boolean) => save({ hide_amounts_in_push: !v }),
    setNotif: (ch: Channel, v: boolean) => save({ notif_prefs: { ...view.notif, [ch]: v } }),
    setLockDelay: async (s: number) => { await patch({ lockDelayS: s }); await save({ lock_delay_s: s }); },
    setLang: async (l: 'fr' | 'en') => { await patch({ lang: l }); await save({ language: l }); },
    setThreshold: async (pct: number): Promise<Result> => {
      try {
        await api.rpc('set_concentration_threshold', { p_pct: pct }, 0);
        local = { ...local, concentration_threshold_pct: pct };
        bump((n) => n + 1);
        return 'ok';
      } catch (e) { return resultOf(e); }
    },
    setConsent: async (kind: string, granted: boolean): Promise<Result> => {
      try {
        await api.rpc('record_consents', { p_items: [{ kind, granted, text_version: '0.1' }] }, 0);
        if (kind !== 'service') {
          const cur = st.consents ?? { ai: false, crash: false };
          await patch({ consents: kind === 'ai_categorisation' ? { ...cur, ai: granted } : { ...cur, crash: granted } });
        }
        void d?.refresh();
        return 'ok';
      } catch (e) { return resultOf(e); }
    },
    signOutOthers: async (): Promise<Result> => {
      try {
        await api.rpc('revoke_other_devices', { p_current: await deviceId() }, 0);
        void d?.refresh();
        return 'ok';
      } catch (e) { return resultOf(e); }
    },
    /** B8.8: Edge `account-export` → signed link (24 h). */
    exportData: async (): Promise<{ r: Result | 'rate' | 'demo'; url?: string }> => {
      try {
        const x = await api.fn<{ url: string; expires_at: string }>('account-export', {}, 30_000);
        return { r: 'ok', url: x.url };
      } catch (e) {
        if (e instanceof ApiError && e.code === 'RATE_LIMITED') return { r: 'rate' };
        if (e instanceof ApiError && e.messageKey === 'export.demo') return { r: 'demo' };
        return { r: resultOf(e) };
      }
    },
    /** B8.8: Edge `account-delete` with the typed word (the server deletes everything). */
    deleteAccount: async (word: string): Promise<Result | 'rate'> => {
      try {
        await api.fn('account-delete', { confirm: word }, 30_000);
        local = {};
        return 'ok';
      } catch (e) {
        if (e instanceof ApiError && e.code === 'RATE_LIMITED') return 'rate';
        return resultOf(e);
      }
    },
    demoReset: async (): Promise<Result> => {
      try {
        await api.fn('account-demo-reset', {}, 30_000);
        local = {};
        const e = await getEngine(api).catch(() => null);
        await e?.resetTransactions().catch(() => {}); // the clone has new rows: sync again from the start
        void d?.refresh();
        return 'ok';
      } catch (e) { return resultOf(e); }
    },
  };
  return { view, actions };
}

/** B23 list (online). */
export function useDevices() {
  const { api } = useApp();
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.rpc<{ devices: Device[] }>('list_devices', { p_current: await deviceId() }, 0);
      setDevices(r.devices); setFailed(false);
    } catch { setFailed(true); }
    setLoading(false);
  }, [api]);
  useEffect(() => {
    const id = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(id);
  }, [load]);
  const revoke = useCallback(async (dev: Device): Promise<Result> => {
    try {
      await api.rpc('revoke_device', { p_device_id: dev.id, p_current: await deviceId() }, 0);
      return 'ok';
    } catch (e) { return resultOf(e); }
  }, [api]);
  return { devices, loading, failed, reload: load, revoke };
}
