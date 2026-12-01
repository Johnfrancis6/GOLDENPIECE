/**
 * B23 Appareils connectés (B8.7): B16 sub-page, one C7 list card of 64 dp rows
 * (smartphone · model + "Cet appareil" tag / activity · city), tap → C9 sheet
 * with three key-values and the destructive confirm; biometric / app PIN first,
 * then the row fades out (220 ms) and the list closes the gap; C11 toast.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { useT } from '../../i18n';
import { Button, FailedState, Icon, ListCard, Sheet, SkeletonRow, Tag, TopBar, Txt, useLargeFont, useReducedMotion, useToast } from '../../ui';
import { formatDate, formatTime, type Lang } from '../../lib/format';
import { deviceLine, sortDevices, type Device } from '../../lib/settings';
import type { Result } from './SettingsScreen';

const M = T.layout.screenMargin;
const DR = T.block.deviceRow;

export type DevicesProps = {
  devices: Device[] | null;
  loading: boolean;
  failed: boolean;
  tz: string;
  lang: Lang;
  now: Date;
  onBack: () => void;
  onRetry: () => void;
  confirm: () => Promise<boolean>;
  /** Revoke one device (the current one signs out here). */
  onRevoke: (d: Device) => Promise<Result>;
  initialOpen?: string;
};

function KV({ k, v }: { k: string; v: string }) {
  const large = useLargeFont();
  return (
    <View style={{ flexDirection: large ? 'column' : 'row', justifyContent: 'space-between', gap: large ? 2 : 12, paddingVertical: 8 }}>
      <Txt v="body" tone="secondary">{k}</Txt>
      <Txt v="body" weight={500} align={large ? undefined : 'right'} style={{ flexShrink: 1 }}>{v}</Txt>
    </View>
  );
}

function DeviceRow({ d, line, gone, onPress, onGone }: { d: Device; line: string; gone: boolean; onPress: () => void; onGone: () => void }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const op = useState(() => new Animated.Value(1))[0];
  const [h, setH] = useState<number | null>(null);
  const hv = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    if (!gone) return;
    if (reduced) { onGone(); return; }
    hv.setValue(h ?? DR.row.minHeight);
    Animated.sequence([
      Animated.timing(op, { toValue: 0, duration: DR.remove.fadeMs, useNativeDriver: false }),
      Animated.timing(hv, { toValue: 0, duration: DR.remove.collapseMs, useNativeDriver: false }),
    ]).start(onGone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);
  const a11y = d.is_current ? `${d.model}, ${t('B23.current').toLowerCase()}` : `${d.model}, ${line}`;
  return (
    <Animated.View style={{ opacity: op, height: gone && !reduced ? hv : undefined, overflow: 'hidden' }}
      onLayout={(e) => { if (h === null) setH(e.nativeEvent.layout.height); }}>
      <PressRow onPress={onPress} a11y={a11y} pressed={T.component.listRow.pressed[scheme]}>
          <Icon name="smartphone" size={20} color={c.text.secondary} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, rowGap: 2 }}>
              <Txt v="body" numberOfLines={1} style={{ flexShrink: 1 }}>{d.model}</Txt>
              {d.is_current ? <Tag label={t('B23.current')} /> : null}
            </View>
            <Txt v="caption" tone="secondary">{line}</Txt>
          </View>
      </PressRow>
    </Animated.View>
  );
}

function PressRow({ children, onPress, pressed, a11y }: { children: ReactNode; onPress: () => void; pressed: string; a11y: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} style={({ pressed: p }) => ({ backgroundColor: p ? pressed : 'transparent', minHeight: DR.row.minHeight,
      flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 })}>
      {children}
    </Pressable>
  );
}

export function DevicesScreen(p: DevicesProps) {
  const { c } = useTheme();
  const t = useT();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<Device[] | null>(p.devices ? sortDevices(p.devices) : null);
  const [open, setOpen] = useState<Device | null>(() => p.devices?.find((d) => d.id === p.initialOpen) ?? null);
  const [gone, setGone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // a fresh list from the route replaces the shown one (not while a row leaves)
  const [src, setSrc] = useState(p.devices);
  if (p.devices !== src) { setSrc(p.devices); if (!gone) setList(p.devices ? sortDevices(p.devices) : null); }

  const revoke = async (d: Device) => {
    if (!(await p.confirm())) return;
    setBusy(true);
    const r = await p.onRevoke(d);
    setBusy(false);
    setOpen(null);
    if (r === 'ok') {
      if (!d.is_current) { setGone(d.id); toast.show({ kind: 'success', text: t('B23.toast', { model: d.model }) }); }
    } else toast.show({ text: r === 'offline' ? t('S7.offline') : t('B23.error') });
  };

  const others = (list ?? []).filter((d) => !d.is_current && d.id !== gone).length;
  let body;
  if (p.loading && !list) body = <View style={{ marginTop: 20, gap: 12 }}><SkeletonRow /><SkeletonRow /></View>;
  else if (!list) body = <View style={{ marginTop: 24 }}><FailedState what={t('B23.failed')} onRetry={p.onRetry} /></View>;
  else {
    body = (
      <View>
        <ListCard insetLeft={T.block.settingsList.row.hairlineInset} style={{ marginTop: 20 }}>
          {list.map((d) => (
            <DeviceRow key={d.id} d={d} line={deviceLine(d, p.now, p.tz, p.lang)} gone={gone === d.id} onPress={() => setOpen(d)}
              onGone={() => { setList((l) => (l ?? []).filter((x) => x.id !== d.id)); setGone(null); }} />
          ))}
        </ListCard>
        <Txt v="caption" tone="secondary" style={{ marginTop: 8 }}>{others === 0 ? t('B23.foot.alone') : t('B23.foot')}</Txt>
      </View>
    );
  }
  const at = (s: string) => {
    const d = new Date(s);
    return `${formatDate(d, p.tz, p.lang, d.getUTCFullYear() !== p.now.getUTCFullYear())}, ${formatTime(d, p.tz)}`;
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={p.onBack} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: M, paddingBottom: insets.bottom + 40 }}>
        <Txt v="titleScreen" accessibilityRole="header" style={{ marginTop: 4 }}>{t('B23.title')}</Txt>
        <Txt v="caption" tone="secondary" style={{ marginTop: 4 }}>{t('B23.line')}</Txt>
        {body}
      </ScrollView>
      <Sheet open={!!open} title={open?.model ?? ''} onClose={() => setOpen(null)}
        footer={open ? (
          <Button variant="destructiveConfirm" block loading={busy} label={open.is_current ? t('B23.btn.self') : t('B23.btn')}
            onPress={() => void revoke(open)} />
        ) : undefined}>
        {open ? (
          <View style={{ paddingBottom: 8 }}>
            <KV k={t('B23.k.last')} v={open.is_current ? deviceLine(open, p.now, p.tz, p.lang) : at(open.last_active_at)} />
            <KV k={t('B23.k.city')} v={open.approx_city ?? t('B23.unknownCity')} />
            <KV k={t('B23.k.first')} v={at(open.first_seen_at)} />
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}
