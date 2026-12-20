/**
 * S6 pieces (B8.5), composed from validated items:
 *  - C15 score badge (icon + word, band colours)
 *  - B4 full alert card (head badge / tag + time, reason, operation line, action line;
 *    highlighted edge for the newest > 70) and B4 compact row (history)
 *  - C22 status timeline (done / current with halo / to come / final legit or blocked)
 *  - G8 score gauge (three zones, marker, names; stacked at 200 %)
 *  - phrase → text (X §1 reasons with category and feature names)
 */
import { useEffect, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { T, useTheme } from '../../theme';
import { Card, EASE, Icon, ListRow, ND, Tag, Txt, institutionColour, initials, useLargeFont, useReducedMotion, type IconName } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { formatAge, formatDate, formatMoney, formatTime } from '../../lib/format';
import { categoryName } from '../../lib/home';
import { actionKey, bandOf, gauge, headline, outcomeKey, type AlertItem, type Band, type Phrase, type Step } from '../../lib/alerts';

const SB = T.component.scoreBadge;
const AC = T.block.alertCard;
const TL = T.component.timeline;
const G8 = T.chart.scoreGauge;
const BD = T.component.badge;

type TFn = ReturnType<typeof useT>;

/** X §1 phrase → sentence (category named in lower case, UNUSUAL_COMBINATION features). */
export function phraseText(ph: Phrase | null, t: TFn): string {
  if (!ph) return '';
  const params: Record<string, string | number> = { ...ph.params };
  if (ph.category !== undefined) {
    const n = categoryName(ph.category, t.lang) ?? t('category.uncategorised');
    params.category = ph.key.startsWith('alert.') ? n : n.toLowerCase();
  }
  if (ph.f1) params.f1 = t(`feature.${ph.f1}` as StringKey);
  if (ph.f2) params.f2 = t(`feature.${ph.f2}` as StringKey);
  return t(ph.key as StringKey, params);
}

export const bandWord = (b: Band, t: TFn) => t(`C15.${b}` as StringKey);

/** C15 score badge. */
export function ScoreBadge({ band }: { band: Band }) {
  const { scheme } = useTheme();
  const t = useT();
  const k = SB[scheme][band];
  const TG = T.component.tag;
  return (
    <View accessible accessibilityLabel={t('C15.a11y', { band: bandWord(band, t) })}
      style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: TG.gap, borderRadius: TG.radius,
        paddingHorizontal: TG.paddingX, paddingVertical: TG.paddingY, backgroundColor: k.fill }}>
      <Icon name={SB.bands[band].icon as IconName} size={TG.icon.size} stroke={TG.icon.stroke} color={k.text} />
      <Txt spec={TG.label} color={k.text}>{bandWord(band, t)}</Txt>
    </View>
  );
}

/** C21 small monogram on the payee / operator name. */
export function Monogram({ name, size }: { name: string; size: 24 | 40 }) {
  const fs = size === 24 ? 10 : 14;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: institutionColour(name || '?'), alignItems: 'center', justifyContent: 'center' }}>
      <Txt fixed spec={{ size: fs, lineHeight: fs + 4, weight: 600 }} color={BD.institution.text}>{initials(name || '?')}</Txt>
    </View>
  );
}

function HeadBadge({ a }: { a: AlertItem }) {
  const t = useT();
  if (a.kind === 'budget') return <Tag icon="wallet" label={t('B4.tag.budget')} />;
  if (a.kind === 'concentration') return <Tag icon="chart-pie" label={t('B4.tag.concentration')} />;
  return <ScoreBadge band={bandOf(a)} />;
}

export function opText(a: AlertItem, t: TFn, tz: string): string {
  if (!a.tx) return '';
  const op = a.tx.op_type ? t(`op.${a.tx.op_type}` as StringKey) : '';
  const who = a.tx.cp_name || a.tx.account?.display_name || op;
  const time = formatTime(new Date(a.tx.booking_ts), tz);
  return op && who !== op ? `${who} · ${op.toLowerCase()}, ${time}` : `${who}, ${time}`;
}

/** B4 full card (L1). `enter` animates a live arrival only (never the first render). */
export function AlertCard({ a, highlight, hidden, tz, now, pending, enter, onPress }: {
  a: AlertItem; highlight: boolean; hidden: boolean; tz: string; now: Date; pending: boolean; enter?: boolean; onPress: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const large = useLargeFont();
  const reduced = useReducedMotion();
  const v = useState(() => new Animated.Value(enter ? 0 : 1))[0];
  useEffect(() => {
    if (!enter) return;
    Animated.timing(v, { toValue: 1, duration: reduced ? AC.motion.reduced.fadeMaxMs : AC.motion.enter.durationMs, easing: EASE.enter, useNativeDriver: ND }).start();
  }, [enter, reduced, v]);
  const reason = phraseText(headline(a, 'long'), t);
  const ak = actionKey(a);
  const action = ak ? t(ak) : '';
  const amt = a.tx ? formatMoney({ m: -Number(a.tx.amount.m), c: a.tx.amount.c }, t.lang, { row: true, hidden }) : '';
  const op = opText(a, t, tz);
  const when = formatAge(new Date(a.created_at), now, tz, t.lang);
  const label = t('B4.a11y', { band: a.kind === 'budget' ? t('B4.tag.budget') : a.kind === 'concentration' ? t('B4.tag.concentration') : bandWord(bandOf(a), t),
    reason, op: [op, amt, when].filter(Boolean).join(', '), action });
  return (
    <Animated.View style={{ opacity: v, transform: reduced ? [] : [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [AC.motion.enter.translateYDp[0], 0] }) }] }}>
      <Card variant={highlight ? 'highlighted' : 'plain'} onPress={onPress} a11yLabel={label}>
        <View style={{ flexDirection: large ? 'column' : 'row', alignItems: large ? 'flex-start' : 'center', gap: large ? 4 : 8 }}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', flex: large ? undefined : 1 }}>
            <HeadBadge a={a} />
            {pending ? <Tag label={t('A2.pending')} /> : null}
          </View>
          <Txt v="caption" tone="secondary">{when}</Txt>
        </View>
        <Txt v="bodyStrong" style={{ marginTop: AC.reason.gapTop }}>{reason}</Txt>
        {a.tx ? (
          <View style={{ flexDirection: large ? 'column' : 'row', alignItems: large ? 'flex-start' : 'center', gap: AC.operation.gap, marginTop: AC.operation.gapTop }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: AC.operation.gap, flex: large ? undefined : 1 }}>
              <Monogram name={a.tx.cp_name ?? ''} size={24} />
              <Txt v="caption" tone="secondary" style={{ flex: 1 }}>{op}</Txt>
            </View>
            <Txt v="amountRow">{amt}</Txt>
          </View>
        ) : null}
        {action ? <Txt v="label" color={c.brand.text} weight={600} style={{ marginTop: AC.actionLine.gapTop }}>{action}</Txt> : null}
      </Card>
    </Animated.View>
  );
}

/** B4 compact row (history): short reason, outcome · date, amount with the C15 badge / C14 tag under it. */
export function AlertRow({ a, hidden, tz, onPress }: { a: AlertItem; hidden: boolean; tz: string; onPress: () => void }) {
  const t = useT();
  const title = phraseText(headline(a, 'short'), t) || phraseText(headline(a, 'long'), t);
  const date = formatDate(new Date(a.created_at), tz, t.lang);
  const sub = `${t(outcomeKey(a))} · ${date}`;
  const amt = a.tx ? formatMoney({ m: -Number(a.tx.amount.m), c: a.tx.amount.c }, t.lang, { row: true, hidden }) : null;
  return (
    <ListRow title={title} subtitle={sub} onPress={onPress}
      value={amt ? <Txt v="amountRow" align="right">{amt}</Txt> : undefined}
      valueSub={<View style={{ alignItems: 'flex-end', marginTop: amt ? 4 : 0 }}><HeadBadge a={a} /></View>}
      a11yLabel={[title, sub, amt].filter(Boolean).join(', ')} />
  );
}

// ── C22 status timeline ───────────────────────────────────────────────────
function Halo({ colour }: { colour: string }) {
  const reduced = useReducedMotion();
  const v = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: TL.current.halo.cycleMs, easing: EASE.enter ?? Easing.linear, useNativeDriver: ND }));
    loop.start();
    return () => loop.stop();
  }, [reduced, v]);
  if (reduced) return null;
  const d = TL.current.dot;
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', width: d, height: d, borderRadius: d / 2, backgroundColor: colour,
      opacity: v.interpolate({ inputRange: [0, 1], outputRange: TL.current.halo.opacity as [number, number] }),
      transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: TL.current.halo.scale as [number, number] }) }] }} />
  );
}

function Marker({ state }: { state: Step['state'] }) {
  const { c, scheme } = useTheme();
  const M = TL.marker;
  if (state === 'done' || state === 'legit' || state === 'fraud') {
    const fill = state === 'fraud' ? c.loss : c.gain;
    return (
      <View style={{ width: M, height: M, borderRadius: M / 2, backgroundColor: fill, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={state === 'fraud' ? 'x' : 'check'} size={TL.done.iconSize} stroke={2.5} color={TL.done.mark[scheme]} />
      </View>
    );
  }
  if (state === 'current') {
    const col = TL.current[scheme];
    return (
      <View style={{ width: M, height: M, alignItems: 'center', justifyContent: 'center' }}>
        <Halo colour={col} />
        <View style={{ width: TL.current.dot, height: TL.current.dot, borderRadius: TL.current.dot / 2, backgroundColor: col }} />
      </View>
    );
  }
  return (
    <View style={{ width: M, height: M, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: TL.todo.ring, height: TL.todo.ring, borderRadius: TL.todo.ring / 2, borderWidth: TL.todo.border, borderColor: c.border.control }} />
    </View>
  );
}

export function Timeline({ steps, tz, bank }: { steps: Step[]; tz: string; bank: string }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const large = useLargeFont();
  return (
    <Card style={{ paddingTop: 18, paddingBottom: 6 }}>
      <View accessibilityLiveRegion="polite">
        {steps.map((s, i) => {
          const title = t(s.key as StringKey, { bank });
          const time = s.at ? formatTime(new Date(s.at), tz) : '';
          const tone = s.state === 'todo' ? c.text.secondary : s.state === 'legit' ? c.gain : s.state === 'fraud' ? c.loss : c.text.primary;
          const last = i === steps.length - 1;
          return (
            <View key={s.key} accessible accessibilityLabel={[title, s.detail ? t(s.detail as StringKey) : '', time].filter(Boolean).join(', ')}
              style={{ flexDirection: 'row', gap: TL.gap }}>
              <View style={{ width: TL.marker, alignItems: 'center' }}>
                <Marker state={s.state} />
                {!last ? <View style={{ width: TL.connector.width, flex: 1, minHeight: 12, backgroundColor: TL.connector[scheme], marginVertical: 2 }} /> : null}
              </View>
              <View style={{ flex: 1, paddingBottom: last ? 12 : TL.stepGap, flexDirection: large ? 'column' : 'row', gap: large ? 2 : 8 }}>
                <View style={{ flex: large ? undefined : 1 }}>
                  <Txt spec={{ size: 15, lineHeight: 22, weight: s.state === 'legit' || s.state === 'fraud' ? 600 : 500 }} color={tone}>{title}</Txt>
                  {s.detail ? <Txt v="caption" tone="secondary">{t(s.detail as StringKey)}</Txt> : null}
                </View>
                {time ? <Txt spec={{ size: 13, lineHeight: 22, weight: 400, tabular: true }} tone="secondary">{time}</Txt> : null}
              </View>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

// ── G8 score gauge ────────────────────────────────────────────────────────
export function Gauge({ score, band, width }: { score: number | null; band: Band; width: number }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const large = useLargeFont();
  const reduced = useReducedMotion();
  const g = gauge(score, band);
  const zones = G8.zones[scheme];
  const names = [t('C15.normal'), t('C15.confirm'), t('C15.notified')];
  const segW = [0.4, 0.3, 0.3].map((f) => f * width - (G8.gap * 2) / 3);
  const x = useState(() => new Animated.Value(reduced ? g.at * width : 0))[0];
  const [lit, setLit] = useState(reduced);
  useEffect(() => {
    if (reduced) return;
    Animated.timing(x, { toValue: g.at * width, duration: G8.motion.markerMs, easing: EASE.enter, useNativeDriver: ND }).start();
    const id = setTimeout(() => setLit(true), G8.motion.markerMs - G8.motion.zoneFadeMs);
    return () => clearTimeout(id);
  }, [g.at, width, reduced, x]);
  const M = G8.marker.size;
  const ring = G8.marker.ring;
  const sheet = c.surface2;
  return (
    <View accessible accessibilityLabel={t('G8.a11y', { zone: names[g.zone] })}>
      <View style={{ height: M, justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', gap: G8.gap, height: G8.track }}>
          {segW.map((w, i) => (
            <View key={i} style={{ width: w, height: G8.track, backgroundColor: zones[i], opacity: i === g.zone && lit ? 1 : G8.inactiveOpacity,
              borderTopLeftRadius: i === 0 ? G8.radiusEnds : 0, borderBottomLeftRadius: i === 0 ? G8.radiusEnds : 0,
              borderTopRightRadius: i === 2 ? G8.radiusEnds : 0, borderBottomRightRadius: i === 2 ? G8.radiusEnds : 0 }} />
          ))}
        </View>
        <Animated.View style={{ position: 'absolute', left: -(M + ring * 2) / 2, width: M + ring * 2, height: M + ring * 2, borderRadius: (M + ring * 2) / 2,
          backgroundColor: sheet, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: x }] }}>
          <View style={{ width: M, height: M, borderRadius: M / 2, backgroundColor: c.text.primary }} />
        </Animated.View>
      </View>
      {large ? (
        <View style={{ marginTop: G8.names.gapAbove, gap: 4 }}>
          {names.map((n, i) => (
            <View key={n} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: zones[i] }} />
              <Txt spec={{ size: 12, lineHeight: 16, weight: i === g.zone ? 600 : 400 }} color={i === g.zone ? zones[i] : c.text.secondary}>{n}</Txt>
            </View>
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: G8.names.gapAbove }}>
          {names.map((n, i) => (
            <Txt key={n} spec={{ size: 12, lineHeight: 16, weight: i === g.zone ? 600 : 400 }} color={i === g.zone ? zones[i] : c.text.secondary}
              style={{ flexShrink: 0 }}>{n}</Txt>
          ))}
        </View>
      )}
    </View>
  );
}
