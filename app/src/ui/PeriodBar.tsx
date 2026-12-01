/**
 * C12 period selector — expandable bar "Période" (components/navigation.md §4).
 * Closed: 40 dp `surface3` pill "Période" + value + chevron (48 dp target).
 * Open: a 240 dp menu card over the content (does not push the layout),
 * 48 dp rows, selected SemiBold in `selectedText` + `check`; closes on
 * choice, outside tap or back. Motion: fade + rise 8 dp (quick), chevron 180°.
 */
import { useEffect, useState } from 'react';
import { Animated, BackHandler, Pressable, View } from 'react-native';
import { T, useTheme } from '../theme';
import { useT } from '../i18n';
import { EASE, Icon, ND, Txt, useReducedMotion } from './base';

const PS = T.component.navigation.periodSelector;

export type PeriodOption<K extends string> = { key: K; label: string };

export function PeriodBar<K extends string>({ value, options, onChange, initialOpen }: {
  value: K; options: PeriodOption<K>[]; onChange: (k: K) => void; initialOpen?: boolean;
}) {
  const { c, scheme } = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(!!initialOpen);
  const a = useState(() => new Animated.Value(initialOpen ? 1 : 0))[0];
  useEffect(() => {
    if (reduced) { a.setValue(open ? 1 : 0); return; }
    Animated.timing(a, { toValue: open ? 1 : 0, duration: T.motion.duration.quick, easing: EASE.enter, useNativeDriver: ND }).start();
  }, [open, a, reduced]);
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setOpen(false); return true; });
    return () => sub.remove();
  }, [open]);
  const current = options.find((o) => o.key === value)?.label ?? '';
  const menu = PS.menu;
  const sel = menu.selectedText[scheme];
  const rot = a.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });
  return (
    <View style={{ zIndex: 10, alignSelf: 'flex-start' }}>
      <Pressable onPress={() => setOpen((x) => !x)} accessibilityRole="button" accessibilityState={{ expanded: open }}
        accessibilityLabel={t('C12.periodA11y', { v: current })} hitSlop={4}
        style={({ pressed }) => ({ minHeight: 48, justifyContent: 'center', opacity: pressed ? 0.85 : 1 })}>
        <View style={{ height: PS.closedHeight, borderRadius: 999, backgroundColor: c.surface3, flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 12, gap: 6 }}>
          <Txt spec={{ size: 13, lineHeight: 18, weight: 400 }} tone="secondary">{t('C12.period')}</Txt>
          <Txt spec={{ size: 13, lineHeight: 18, weight: 600 }}>{current}</Txt>
          <Animated.View style={{ transform: [{ rotate: rot }] }}><Icon name="chevron-down" size={20} color={c.text.secondary} /></Animated.View>
        </View>
      </Pressable>
      {open ? (
        <>
          {/* outside tap closes (covers the screen around the bar) */}
          <Pressable onPress={() => setOpen(false)} accessible={false} style={{ position: 'absolute', top: -2000, left: -400, width: 3000, height: 5000 }} />
          <Animated.View accessibilityRole="radiogroup"
            style={{ position: 'absolute', top: 48, left: 0, width: menu.width, borderRadius: menu.radius, overflow: 'hidden',
              backgroundColor: menu[scheme].fill, borderWidth: 1, borderColor: menu[scheme].border, elevation: 8,
              opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
            {options.map((o) => {
              const on = o.key === value;
              return (
                <Pressable key={o.key} onPress={() => { setOpen(false); onChange(o.key); }} accessibilityRole="radio" accessibilityState={{ checked: on }}
                  style={({ pressed }) => ({ minHeight: menu.rowHeight, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8, backgroundColor: pressed ? c.surface3 : undefined })}>
                  <Txt spec={{ size: 15, lineHeight: 22, weight: on ? 600 : 400 }} color={on ? sel : undefined} style={{ flex: 1 }}>{o.label}</Txt>
                  {on ? <Icon name="check" size={20} color={c.brand.text} /> : null}
                </Pressable>
              );
            })}
          </Animated.View>
        </>
      ) : null}
    </View>
  );
}
