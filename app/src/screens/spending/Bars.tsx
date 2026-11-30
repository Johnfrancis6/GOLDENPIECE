/**
 * G3 — spending by category vs previous month (charts/g3-bars.md), inside the
 * Aperçu frame whose value line is the S5 hero: legend, one 48 dp row per
 * category (C21 24 badge, name 84, bar 16 in the category colour with the
 * previous-month "v" arrow, amount 68), top 6 + "Autres" + "Voir les N",
 * scrub (tap / drag) and previous / next drive the hero, release restores.
 */
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { T, useTheme } from '../../theme';
import { Button, CategoryBadge, EASE, ND, Txt, useLargeFont, useReducedMotion } from '../../ui';
import { useT } from '../../i18n';
import { formatAmount } from '../../lib/format';
import type { BarRow } from '../../lib/spending';

const BR = T.chart.bars;
const ITEMS = T.component.badge.category.items as Record<string, { dark: { icon: string }; light: { icon: string } }>;
const ARROW = 'M1.5,1.2L10.5,1.2L6,6.8Z'; // 9 × 5.6 in a 12 × 8 box, tip down

export type BarView = BarRow & { name: string; badge: string; a11yChange?: string };

export function barColour(badge: string, scheme: 'dark' | 'light'): string {
  return (ITEMS[badge] ?? ITEMS.Autres)[scheme].icon;
}

/** Arrow x (centre) and placement for one bar (G3 §3). Pure, tested. */
export function arrowPlace(spent: number, prev: number, k: number): { cx: number; inside: boolean } | null {
  if (prev <= 0) return null;
  const barW = spent * k;
  const px = prev * k;
  if (prev <= spent) return { cx: Math.max(6, Math.min(px, barW - 9)), inside: true };
  return { cx: Math.max(px, barW + 7), inside: false };
}

export function Bars({ rows, currency, hidden, prevOn, selected, onScrub, month }: {
  rows: BarView[]; currency: string; hidden: boolean; prevOn: boolean; selected: number | null;
  onScrub: (i: number | null) => void; month: string;
}) {
  const large = useLargeFont();
  const [track, setTrack] = useState(0);
  const box = useRef<ComponentRef<typeof View>>(null);
  const tops = useRef<number[]>([]);
  const origin = useRef(0);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.spent, prevOn ? r.prev : 0)));
  const k = track > 12 ? (track - 12) / max : 0;

  const hit = (y: number) => {
    const ts = tops.current;
    let i = 0;
    for (let j = 0; j < rows.length; j++) if (ts[j] !== undefined && y >= ts[j]) i = j;
    return i;
  };
  const grant = (e: GestureResponderEvent) => {
    const pageY = e.nativeEvent.pageY;
    const loc = e.nativeEvent.locationY;
    // first touch: page offset of the rows box (scroll moves it) from measure, location as fallback
    origin.current = pageY - loc;
    box.current?.measure?.((_x: number, _y: number, _w: number, _h: number, _px: number, py: number) => { if (typeof py === 'number') { origin.current = py; onScrub(hit(pageY - py)); } });
    onScrub(hit(loc));
  };
  const move = (e: GestureResponderEvent) => onScrub(hit(e.nativeEvent.pageY - origin.current));

  return (
    <View ref={box} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => false}
      onResponderGrant={grant} onResponderMove={move} onResponderRelease={() => onScrub(null)} onResponderTerminate={() => onScrub(null)}
      onResponderTerminationRequest={() => true}>
      {rows.map((r, i) => (
        <BarRowView key={`${month}:${r.id}`} r={r} i={i} k={k} currency={currency} hidden={hidden} prevOn={prevOn}
          dim={selected !== null && selected !== i} large={large}
          onTop={(y) => { tops.current[i] = y; }} onTrack={i === 0 ? setTrack : undefined} />
      ))}
    </View>
  );
}

function BarRowView({ r, i, k, currency, hidden, prevOn, dim, large, onTop, onTrack }: {
  r: BarView; i: number; k: number; currency: string; hidden: boolean; prevOn: boolean; dim: boolean; large: boolean;
  onTop: (y: number) => void; onTrack?: (w: number) => void;
}) {
  const t = useT();
  const amount = formatAmount(r.spent, currency, t.lang, { row: true, hidden });
  const name = <Txt spec={{ size: 13, lineHeight: 18, weight: 400 }} numberOfLines={large ? undefined : 1} style={large ? { flex: 1 } : { width: BR.row.nameWidth }}>{r.name}</Txt>;
  const amt = <Txt spec={{ size: 13, lineHeight: 18, weight: 600, tabular: true }} align="right" numberOfLines={1} style={large ? undefined : { width: BR.row.amountWidth }}>{amount}</Txt>;
  const bar = <Bar r={r} i={i} k={k} prevOn={prevOn} onTrack={onTrack} />;
  const a11y = `${r.name}, ${amount}${r.a11yChange ? `, ${r.a11yChange}` : ''}`;
  const op = useDim(dim);
  const onLayout = (e: LayoutChangeEvent) => onTop(e.nativeEvent.layout.y);
  if (large) {
    return (
      <Animated.View onLayout={onLayout} accessible accessibilityLabel={a11y} style={{ opacity: op, paddingBottom: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: BR.row.gap, minHeight: 32 }}>
          <CategoryBadge category={r.badge} size="small" />{name}{amt}
        </View>
        <View style={{ marginTop: 6 }}>{bar}</View>
      </Animated.View>
    );
  }
  return (
    <Animated.View onLayout={onLayout} accessible accessibilityLabel={a11y}
      style={{ opacity: op, height: BR.row.height, flexDirection: 'row', alignItems: 'center', gap: BR.row.gap }}>
      <CategoryBadge category={r.badge} size="small" />{name}
      <View style={{ flex: 1 }}>{bar}</View>
      {amt}
    </Animated.View>
  );
}

function useDim(dim: boolean) {
  const reduced = useReducedMotion();
  const v = useState(() => new Animated.Value(dim ? 0.4 : 1))[0];
  useEffect(() => {
    if (reduced) { v.setValue(dim ? 0.4 : 1); return; }
    Animated.timing(v, { toValue: dim ? 0.4 : 1, duration: 150, useNativeDriver: ND }).start();
  }, [dim, reduced, v]);
  return v;
}

function Bar({ r, i, k, prevOn, onTrack }: { r: BarView; i: number; k: number; prevOn: boolean; onTrack?: (w: number) => void }) {
  const { scheme, c } = useTheme();
  const reduced = useReducedMotion();
  const grow = useState(() => new Animated.Value(reduced ? 1 : 0))[0];
  const fade = useState(() => new Animated.Value(reduced ? 1 : 0))[0];
  const w = Math.max(r.spent > 0 ? 2 : 0, r.spent * k);
  const ready = k > 0;
  useEffect(() => {
    if (reduced || !ready) return;
    Animated.sequence([Animated.delay(i * BR.motion.staggerMs),
      Animated.timing(grow, { toValue: 1, duration: BR.motion.growMs, easing: EASE.enter, useNativeDriver: ND })]).start();
    Animated.sequence([Animated.delay(BR.motion.markerFadeDelayMs + i * BR.motion.staggerMs),
      Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: ND })]).start();
  }, [ready, reduced, grow, fade, i]);
  const colour = barColour(r.badge, scheme);
  const arrow = prevOn && ready ? arrowPlace(r.spent, r.prev, k) : null;
  const inside = BR.prevMarker.inside[scheme];
  return (
    <View onLayout={onTrack ? (e) => onTrack(e.nativeEvent.layout.width) : undefined} style={{ height: BR.bar.thickness }}>
      {ready ? (
        <Animated.View style={{ width: w, height: BR.bar.thickness, backgroundColor: colour, borderTopRightRadius: 4, borderBottomRightRadius: 4,
          transformOrigin: 'left', transform: [{ scaleX: grow }] }} />
      ) : null}
      {arrow ? (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: arrow.cx - 6, top: BR.prevMarker.insideTop, opacity: fade }}>
          <Svg width={12} height={8}>
            <Path d={ARROW} fill={arrow.inside ? inside.fill : c.text.primary}
              stroke={arrow.inside && scheme === 'light' ? '#FFFFFF' : 'none'} strokeWidth={1} strokeLinejoin="miter" />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Legend: swatch "Novembre" · arrow "Niveau d'octobre" (no arrow without a previous month). */
export function BarsLegend({ now, prev }: { now: string; prev: string | null }) {
  const { c } = useTheme();
  const spec = { size: 12, lineHeight: 16, weight: 400 };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 4, marginTop: 8, marginBottom: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 12, height: 8, borderTopRightRadius: 2, borderBottomRightRadius: 2, backgroundColor: c.text.secondary }} />
        <Txt spec={spec} tone="secondary">{now}</Txt>
      </View>
      {prev ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Svg width={12} height={8}><Path d={ARROW} fill={c.text.primary} /></Svg>
          <Txt spec={spec} tone="secondary">{prev}</Txt>
        </View>
      ) : null}
    </View>
  );
}

export function ExpandButton({ expanded, total, onPress }: { expanded: boolean; total: number; onPress: () => void }) {
  const t = useT();
  return (
    <Button variant="text" size="small" label={expanded ? t('G3.collapse') : t('G3.expand', { n: total })}
      icon={expanded ? 'chevron-up' : 'chevron-down'} onPress={onPress} style={{ marginLeft: -12, marginTop: 4 }} />
  );
}
