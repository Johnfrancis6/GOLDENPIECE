/**
 * Push (design N, B8.6) — native part. Android only (web preview and demo:
 * nothing). Module scope: the background task that turns the server's data
 * messages into local notifications (text from the i18n keys, in the app
 * language saved at the last start), and cancels. In the app: channels and
 * action categories, the in-context permission (S1 O12: first alert, first
 * budget — never at launch), token registration, and taps / actions → routes.
 */
import { useEffect, useRef } from 'react';
import { Linking, Platform } from 'react-native';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications/build/NotificationChannelManager.types';
import { translate, type StringKey } from '../i18n';
import type { Lang } from '../lib/format';
import { ACCENT, ACTION, CATEGORY, CHANNELS, parsePushData, pushTarget, renderPush, type PushData } from '../lib/push';
import { deviceId } from '../lib/platform/device';
import { useAppMaybe } from './app';

export const PUSH_TASK = 'gp-push';
const LANG_KEY = 'gp.push.lang';
const ASKED_KEY = 'gp.push.asked';
const android = Platform.OS === 'android';

async function savedLang(): Promise<Lang> {
  const v = await AsyncStorage.getItem(LANG_KEY).catch(() => null);
  return v === 'en' ? 'en' : 'fr';
}

/** Data message → local notification (or cancel). Exported for tests. */
export async function handleData(d: PushData | null, lang?: Lang): Promise<'posted' | 'cancelled' | 'ignored'> {
  if (!d) return 'ignored';
  if (d.type === 'cancel') {
    if (d.alert_id) await Notifications.dismissNotificationAsync(d.alert_id).catch(() => {});
    return 'cancelled';
  }
  const r = renderPush(d, lang ?? (await savedLang()));
  if (!r) return 'ignored';
  await Notifications.scheduleNotificationAsync({
    identifier: r.identifier,
    content: {
      title: r.title,
      body: r.body,
      data: r.data as unknown as Record<string, unknown>,
      color: ACCENT,
      sound: r.silent ? false : 'default',
      categoryIdentifier: r.categoryId,
      autoDismiss: true,
      priority: r.channelId === 'security' && !r.silent
        ? Notifications.AndroidNotificationPriority.HIGH : Notifications.AndroidNotificationPriority.DEFAULT,
    },
    trigger: android ? { channelId: r.channelId } : null,
  });
  return 'posted';
}

// Background / killed: data-only messages arrive here (headless JS).
if (android) {
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(PUSH_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const raw = 'actionIdentifier' in data ? null : (data as { data?: unknown }).data;
    await handleData(parsePushData(raw)).catch(() => {});
  });
  void Notifications.registerTaskAsync(PUSH_TASK).catch(() => {});
}

// Foreground: a data message → post it the same way (the user may be on another screen).
if (android) {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const silent = !!(n.request.content.data as { silent?: boolean } | undefined)?.silent;
      return { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: !silent, shouldSetBadge: false };
    },
  });
}

/** Channels (§2) + action categories (§4) in the app language; idempotent. */
export async function setupChannels(lang: Lang) {
  if (!android) return;
  const t = (k: string) => translate(lang, k as StringKey);
  for (const c of CHANNELS) {
    await Notifications.setNotificationChannelAsync(c.id, {
      name: t(`N.channel.${c.id}`),
      importance: c.importance === 'high' ? AndroidImportance.HIGH : AndroidImportance.DEFAULT,
      lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
      lightColor: ACCENT,
      showBadge: false,
      enableVibrate: c.importance === 'high',
    }).catch(() => {});
  }
  await Notifications.setNotificationCategoryAsync(CATEGORY.answer, [
    { identifier: ACTION.yes, buttonTitle: t('N.action.yes'), options: { opensAppToForeground: true, isAuthenticationRequired: true } },
    { identifier: ACTION.no, buttonTitle: t('N.action.no'), options: { opensAppToForeground: true, isAuthenticationRequired: true } },
  ]).catch(() => {});
  await Notifications.setNotificationCategoryAsync(CATEGORY.call, [
    { identifier: ACTION.call, buttonTitle: t('N.action.call'), options: { opensAppToForeground: true } },
  ]).catch(() => {});
}

/** Expo project id (EAS); without it no Expo push token can be minted. */
export function projectId(): string | null {
  const c = Constants as unknown as { expoConfig?: { extra?: { eas?: { projectId?: string } } }; easConfig?: { projectId?: string } };
  return c.easConfig?.projectId ?? c.expoConfig?.extra?.eas?.projectId ?? null;
}

type Rpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;

/** Token → server (`api.register_push_token`). `granted=false` keeps the token with push off. */
export async function registerToken(rpc: Rpc): Promise<'registered' | 'no_project' | 'denied' | 'failed'> {
  if (!android) return 'failed';
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  const granted = !!perm?.granted;
  const pid = projectId();
  if (!pid) return 'no_project';
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: pid });
    await rpc('register_push_token', { p_device_id: await deviceId(), p_token: token, p_enabled: granted });
    return granted ? 'registered' : 'denied';
  } catch {
    return 'failed';
  }
}

/** In-context permission (S1 O12): asked once, at the first alert or the first budget. */
export async function askPushPermission(rpc: Rpc): Promise<boolean> {
  if (!android) return false;
  const cur = await Notifications.getPermissionsAsync().catch(() => null);
  if (cur?.granted) { void registerToken(rpc); return true; }
  if ((await AsyncStorage.getItem(ASKED_KEY).catch(() => null)) === '1' || cur?.canAskAgain === false) return false;
  await AsyncStorage.setItem(ASKED_KEY, '1').catch(() => {});
  const r = await Notifications.requestPermissionsAsync().catch(() => null);
  void registerToken(rpc);
  return !!r?.granted;
}

function open(d: PushData | null, action: string | null) {
  const tg = pushTarget(d, action === Notifications.DEFAULT_ACTION_IDENTIFIER ? null : action);
  router.push({ pathname: tg.path, params: tg.params } as never);
}

/**
 * App side (account mode, past onboarding and unlock): channels, token refresh,
 * taps. A tap on a cold start is handled once the app is ready.
 */
export function usePush(opts: { lang: Lang; ready: boolean; account: boolean; rpc: Rpc }) {
  const { lang, ready, account, rpc } = opts;
  const rpcRef = useRef(rpc);
  useEffect(() => { rpcRef.current = rpc; }, [rpc]);
  useEffect(() => {
    if (!android) return;
    void AsyncStorage.setItem(LANG_KEY, lang).catch(() => {});
    void setupChannels(lang);
  }, [lang]);
  // already granted earlier → refresh the token at each start (it can rotate)
  useEffect(() => {
    if (!android || !ready || !account) return;
    void Notifications.getPermissionsAsync().then((p) => { if (p.granted) void registerToken(rpcRef.current); }).catch(() => {});
    const sub = Notifications.addPushTokenListener(() => { void registerToken(rpcRef.current); });
    return () => sub.remove();
  }, [ready, account]);
  // taps and actions (opens the target; nothing is sent from the notification itself, §5)
  useEffect(() => {
    if (!android || !ready) return;
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      open(parsePushData(last.notification.request.content.data), last.actionIdentifier);
      Notifications.clearLastNotificationResponse();
    }
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      open(parsePushData(r.notification.request.content.data), r.actionIdentifier);
    });
    return () => sub.remove();
  }, [ready]);
  // foreground data message (no notification yet): render it locally
  useEffect(() => {
    if (!android) return;
    const sub = Notifications.addNotificationReceivedListener((n) => {
      const c = n.request.content;
      if (c.title) return; // already a rendered local notification
      const raw = (n.request.trigger as { remoteMessage?: { data?: unknown } } | null)?.remoteMessage?.data ?? c.data;
      void handleData(parsePushData(raw), lang);
    });
    return () => sub.remove();
  }, [lang]);
}

/** S1 O12: the notification permission is asked in context — when `when` first becomes true
 *  (an alert is shown, a budget is created), account mode only, once per install. */
export function useAskPushInContext(when: boolean) {
  const app = useAppMaybe();
  const account = app?.st.mode === 'account' && !!app?.st.deviceRegistered;
  const api = app?.api;
  useEffect(() => {
    if (!android || !when || !account || !api) return;
    void askPushPermission((n, a) => api.rpc(n, a, 0));
  }, [when, account, api]);
}

/** Same rule, imperative (after a budget is saved). */
export function askPushNow(app: { st: { mode?: string | null; deviceRegistered?: boolean }; api: { rpc: (n: string, a: Record<string, unknown>, r?: number) => Promise<unknown> } } | null) {
  if (!android || !app || app.st.mode !== 'account' || !app.st.deviceRegistered) return;
  void askPushPermission((n, a) => app.api.rpc(n, a, 0));
}

/** S7 Notifications (B8.7): channels the user turned off in Android settings (importance NONE),
 *  or every channel when the app's notification permission is off. Web / demo: none. */
export async function mutedChannels(): Promise<Set<string>> {
  const out = new Set<string>();
  if (!android) return out;
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  for (const c of CHANNELS) {
    if (perm && !perm.granted && perm.canAskAgain === false) { out.add(c.id); continue; }
    const ch = await Notifications.getNotificationChannelAsync(c.id).catch(() => null);
    if (ch && ch.importance === AndroidImportance.NONE) out.add(c.id);
  }
  return out;
}

/** Opens the Android settings page of one channel (falls back to the app's settings). */
export async function openChannelSettings(channel: string): Promise<void> {
  if (android) {
    try {
      const pkg = Constants.expoConfig?.android?.package ?? 'com.goldenpiece.app';
      await Linking.sendIntent('android.settings.CHANNEL_NOTIFICATION_SETTINGS', [
        { key: 'android.provider.extra.APP_PACKAGE', value: pkg },
        { key: 'android.provider.extra.CHANNEL_ID', value: channel },
      ]);
      return;
    } catch { /* older Android: app settings */ }
  }
  await Linking.openSettings().catch(() => {});
}
