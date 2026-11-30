/**
 * G5 — Sankey of the month (charts/g5-sankey.md): sources → hub → uses on a
 * 320 dp plot (columns x 104 / 160 / 216, nodes 8 wide), cubic ribbons in the
 * destination colour (0.34 dark / 0.26 light), labels outside the nodes, no
 * hub label. Tap a node → that path stays, the rest at 0.4 (flows × 0.35).
 * At ≥ 150 % font the plot becomes two C7 lists + "Voir le schéma".
 * Motion (M8): hub draws top → bottom, then each side's bands grow out of the
 * hub (scaleX from the hub edge + opacity), nodes and labels fade in.
 */
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { T, useTheme } from '../../theme';
import { Button, Card, Txt, useReducedMotion, ND } from '../../ui';
import { useT } from '../../i18n';
import { formatAmount, formatShare } from '../../lib/format';
import { layoutSankey, ribbon, type FlowNode, type Flows, type Placed } from '../../lib/spending';
import { barColour } from './Bars';

const SK = T.chart.sankey;
const COL = SK.columns;
/** Horizontal transform origin in dp (web wants a CSS string, native an [x, y, z] array). */
const origin = (x: number) => (Platform.OS === 'web' ? `${x}px 0px` : [x, 0, 0]) as never;
const bez = (b: number[]) => Easing.bezier(b[0], b[1], b[2], b[3]);

export type NodeView = FlowNode & { name: string; badge: string };

export function nodeColour(n: Pick<FlowNode, 'id' | 'kind' | 'side'> & { badge: string }, scheme: 'dark' | 'light', warning: string): string {
  if (n.id === '__fromSavings') return warning;
  if (n.side === 'source') return barColour('Revenus', scheme);
  if (n.kind === 'savings') return barColour('Épargne', scheme);
  return barColour(n.badge, scheme);
}

export function Sankey({ flows, names, currency, hidden, selected, onSelect, width }: {
  flows: Flows; names: (n: FlowNode) => { name: string; badge: string }; currency: string; hidden: boolean;
  selected: number | null; onSelect: (i: number | null) => void; width: number;
}) {
  const { c, scheme } = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const L = layoutSankey(flows, { fit: 340, slot: SK.labelSlotMin, gap: SK.nodeGap, top: SK.topPadding });
  const sx = width / COL.widthDp;
  const xS = COL.sourcesNodeX * sx, xH = COL.hubX * sx, xU = COL.usesNodeX * sx, nw = COL.nodeWidth;
  const hubColour = barColour('Revenus', scheme);
  const alpha = scheme === 'dark' ? 0.34 : 0.26;
  const order: Placed[] = [...L.sources, ...L.uses];
  const isOn = (i: number) => selected === null || selected === i;

  // motion: hub 600 ms, then bands 900 ms (50 ms apart per side), nodes fade 320 ms at ≈ 60 %
  const hub = useState(() => new Animated.Value(reduced ? 1 : 0))[0];
  const left = useState(() => new Animated.Value(reduced ? 1 : 0))[0];
  const right = useState(() => new Animated.Value(reduced ? 1 : 0))[0];
  const nodes = useState(() => new Animated.Value(reduced ? 1 : 0))[0];
  useEffect(() => {
    if (reduced) return;
    const m = SK.motion;
    Animated.sequence([
      Animated.timing(hub, { toValue: 1, duration: m.hubDrawMs, easing: bez(m.hubEasing), useNativeDriver: ND }),
      Animated.parallel([
        Animated.timing(left, { toValue: 1, duration: m.bandsMs, easing: bez(m.bandsEasing), useNativeDriver: ND }),
        Animated.sequence([Animated.delay(m.bandsStaggerMs * L.sources.length),
          Animated.timing(right, { toValue: 1, duration: m.bandsMs, easing: bez(m.bandsEasing), useNativeDriver: ND })]),
        Animated.sequence([Animated.delay(m.bandsMs * 0.45), Animated.timing(nodes, { toValue: 1, duration: m.nodesFadeMs, useNativeDriver: ND })]),
      ]),
    ]).start();
  }, [reduced, hub, left, right, nodes, L.sources.length]);

  const label = (p: Placed, i: number, side: 'left' | 'right') => {
    const nm = names(p);
    const share = flows.income > 0 ? formatShare((p.amount / flows.income) * 100, t.lang) : null;
    const amount = formatAmount(p.amount, currency, t.lang, { row: true, hidden });
    return (
      <Pressable key={`l${i}`} onPress={() => onSelect(selected === i ? null : i)}
        accessibilityRole="button" accessibilityLabel={`${nm.name}, ${amount}${share ? `, ${share}` : ''}`}
        style={{ position: 'absolute', top: p.slotY - 7, height: p.slotH + 14, justifyContent: 'center',
          ...(side === 'left' ? { left: 0, width: xS - 6 } : { left: xU + nw + 6, right: 0 }) }}>
        <Animated.View style={{ opacity: Animated.multiply(nodes, isOn(i) ? 1 : 0.4) }}>
          <Txt fixed={false} spec={{ size: 12, lineHeight: 16, weight: 400 }} align={side === 'left' ? 'right' : 'left'} numberOfLines={2}>{nm.name}</Txt>
          <Txt spec={{ size: 12, lineHeight: 16, weight: 600, tabular: true }} align={side === 'left' ? 'right' : 'left'} numberOfLines={1}>{amount}</Txt>
        </Animated.View>
      </Pressable>
    );
  };

  return (
    <View style={{ width, height: L.height }} accessibilityLabel={`${t('G5.hub')}, ${formatAmount(flows.income, currency, t.lang, { hidden })}`}>
      <Pressable style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} onPress={() => onSelect(null)} accessible={false} />
      {/* left bands grow out of the hub towards the sources */}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height: L.height, opacity: left,
        transformOrigin: origin(xH), transform: [{ scaleX: left }] }}>
        <Svg width={width} height={L.height}>
          {L.sources.map((p, i) => (
            <Path key={i} d={ribbon(xS + nw, p.y, p.h, xH, p.bandY, p.h)} fill={hubColour} fillOpacity={alpha * (isOn(i) ? 1 : 0.35)} />
          ))}
        </Svg>
      </Animated.View>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height: L.height, opacity: right,
        transformOrigin: origin(xH + nw), transform: [{ scaleX: right }] }}>
        <Svg width={width} height={L.height}>
          {L.uses.map((p, j) => {
            const i = L.sources.length + j;
            const nm = names(p);
            return <Path key={j} d={ribbon(xH + nw, p.bandY, p.h, xU, p.y, p.h)} fill={nodeColour({ ...p, badge: nm.badge }, scheme, c.warning)} fillOpacity={alpha * (isOn(i) ? 1 : 0.35)} />;
          })}
        </Svg>
      </Animated.View>
      {/* hub: draws top → bottom, no label (TalkBack reads it on the container) */}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: xH, top: L.hubY, width: nw, height: L.hubH, backgroundColor: hubColour,
        opacity: selected === null ? 1 : 0.4, transformOrigin: 'top', transform: [{ scaleY: hub }] }} />
      {order.map((p, i) => {
        const nm = names(p);
        const x = i < L.sources.length ? xS : xU;
        return (
          <Animated.View key={`n${i}`} pointerEvents="none" style={{ position: 'absolute', left: x, top: p.y, width: nw, height: p.h,
            backgroundColor: nodeColour({ ...p, badge: nm.badge }, scheme, c.warning), opacity: Animated.multiply(nodes, isOn(i) ? 1 : 0.4) }} />
        );
      })}
      {L.sources.map((p, i) => label(p, i, 'left'))}
      {L.uses.map((p, j) => label(p, L.sources.length + j, 'right'))}
    </View>
  );
}

/** ≥ 150 %: two C7 list cards "D'où vient l'argent" / "Où il part" (first 4 uses + "… N de plus"). */
export function FlowLists({ flows, names, currency, hidden, onShowChart }: {
  flows: Flows; names: (n: FlowNode) => { name: string; badge: string }; currency: string; hidden: boolean; onShowChart: () => void;
}) {
  const { c, scheme } = useTheme();
  const t = useT();
  const [all, setAll] = useState(false);
  const shown = all ? flows.uses : flows.uses.slice(0, 4);
  const more = flows.uses.length - shown.length;
  const row = (n: FlowNode, k: string) => {
    const nm = names(n);
    const amount = formatAmount(n.amount, currency, t.lang, { row: true, hidden });
    return (
      <View key={k} accessible accessibilityLabel={`${nm.name}, ${amount}`} style={{ flexDirection: 'row', gap: 12, paddingVertical: 10, alignItems: 'flex-start' }}>
        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: nodeColour({ ...n, badge: nm.badge }, scheme, c.warning), marginTop: 2 }} />
        <View style={{ flex: 1 }}>
          <Txt v="body">{nm.name}</Txt>
          <Txt v="amountRow">{amount}</Txt>
        </View>
      </View>
    );
  };
  return (
    <View style={{ gap: 16 }}>
      <View>
        <Txt spec={{ size: 15, lineHeight: 22, weight: 600 }} accessibilityRole="header" style={{ marginBottom: 8 }}>{t('G5.from')}</Txt>
        <Card>{flows.sources.map((n, i) => row(n, `s${i}`))}</Card>
      </View>
      <View>
        <Txt spec={{ size: 15, lineHeight: 22, weight: 600 }} accessibilityRole="header" style={{ marginBottom: 8 }}>{t('G5.to')}</Txt>
        <Card>
          {shown.map((n, i) => row(n, `u${i}`))}
          {more > 0 ? <Button variant="text" size="small" label={t('G5.more', { n: more })} onPress={() => setAll(true)} style={{ marginLeft: -12 }} /> : null}
        </Card>
      </View>
      <Button variant="text" label={t('G5.showChart')} onPress={onShowChart} style={{ marginLeft: -16 }} />
    </View>
  );
}
