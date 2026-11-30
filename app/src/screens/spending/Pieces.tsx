/**
 * S5 shared pieces: C12 section pills, B8 month pill + C9 month list, C20 "?"
 * + help sheet, B8 controls (previous / next + "Voir en tableau"), freshness
 * line, G0 "Données insuffisantes" box, C5 change text, table sheet rows.
 */
import { type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { T, useTheme } from '../../theme';
import { Button, Icon, IconButton, Sheet, SheetOption, Txt, useLargeFont } from '../../ui';
import { useT } from '../../i18n';
import { formatDate, formatShare, formatTime, type Lang } from '../../lib/format';
import { capitalise, monthName, ymKey, type Ym } from '../../lib/spending';

const M = T.layout.screenMargin;
const PILLS = T.component.navigation.sectionPills;
const FR = T.block.chartFrame;

export type Section = 'overview' | 'flows' | 'budgets';
export const SECTIONS: Section[] = ['overview', 'flows', 'budgets'];
const SECTIONS_S5 = SECTIONS;

/** C12 section pills; S5 by default, S4 passes its own `items` + `ns` (label keys `${ns}.${item}`). */
export function SectionPills<S extends string = Section>({ value, onChange, items, ns = 'S5.pill' }: {
  value: S; onChange: (s: S) => void; items?: readonly S[]; ns?: string;
}) {
  const { c } = useTheme();
  const t = useT();
  const SECTIONS = (items ?? (SECTIONS_S5 as unknown as readonly S[]));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist"
      contentContainerStyle={{ paddingHorizontal: M, gap: PILLS.gap }}>
      {SECTIONS.map((s, i) => {
        const on = s === value;
        const name = t(`${ns}.${s}` as Parameters<typeof t>[0]);
        return (
          <Pressable key={s} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(s)}
            accessibilityLabel={t('S5.pillA11y', { name, i: i + 1, n: SECTIONS.length })} hitSlop={4}
            style={{ minHeight: PILLS.height, borderRadius: 999, paddingHorizontal: PILLS.paddingX, justifyContent: 'center',
              backgroundColor: on ? c.inverse.fill : c.surface3 }}>
            <Txt spec={{ ...PILLS.label, weight: on ? 600 : 500 }} color={on ? c.inverse.onFill : c.text.primary} numberOfLines={1}>{name}</Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** B8 month pill "Mois Novembre" (40 dp, surface3, chevron-down) → C9 month list. */
export function MonthPill({ month, thisYear, onPress }: { month: Ym; thisYear: number; onPress: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const name = capitalise(monthName(month, t.lang, thisYear));
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t('S5.monthA11y', { month: monthName(month, t.lang, thisYear) })}
      hitSlop={4} style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: 40, borderRadius: 999, paddingLeft: 16, paddingRight: 12,
        flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface3, opacity: pressed ? 0.8 : 1 })}>
      <Txt spec={{ size: 13, lineHeight: 18, weight: 400 }} tone="secondary">{t('S5.monthPill')}</Txt>
      <Txt spec={{ size: 13, lineHeight: 18, weight: 600 }}>{name}</Txt>
      <Icon name="chevron-down" size={20} color={c.text.secondary} />
    </Pressable>
  );
}

export function MonthSheet({ open, months, value, thisYear, onPick, onClose }: { open: boolean; months: Ym[]; value: Ym; thisYear: number; onPick: (m: Ym) => void; onClose: () => void }) {
  const t = useT();
  return (
    <Sheet open={open} onClose={onClose} title={t('S5.monthSheet')}>
      {months.map((m) => (
        <SheetOption key={ymKey(m)} label={capitalise(monthName(m, t.lang, thisYear))} selected={ymKey(m) === ymKey(value)} onPress={() => { onPick(m); onClose(); }} />
      ))}
    </Sheet>
  );
}

/** C20 "?" after a word: 16 dp glyph, 48 dp target. */
export function HelpButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={16}
      style={({ pressed }) => ({ marginLeft: 2, transform: [{ scale: pressed ? 0.92 : 1 }] })}>
      <Icon name="circle-help" size={16} color={c.text.secondary} />
    </Pressable>
  );
}

export function HelpSheet({ open, title, text, onClose }: { open: boolean; title: string; text: string; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <Txt v="body" style={{ paddingBottom: 16 }}>{text}</Txt>
    </Sheet>
  );
}

/** B8 controls: previous / next 40 dp icon buttons + "Voir en tableau" (C1 text, right). */
export function FrameControls({ onPrev, onNext, onTable, prevLabel, nextLabel, disabled }: {
  onPrev: () => void; onNext: () => void; onTable: () => void; prevLabel: string; nextLabel: string; disabled?: boolean;
}) {
  const t = useT();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: FR.controlsGapTop }}>
      <IconButton icon="chevron-left" a11yLabel={prevLabel} onPress={onPrev} disabled={disabled} />
      <IconButton icon="chevron-right" a11yLabel={nextLabel} onPress={onNext} disabled={disabled} />
      <View style={{ flex: 1 }} />
      <Button variant="text" size="small" label={t('G3.table')} onPress={onTable} style={{ marginRight: -12 }} />
    </View>
  );
}

export function freshnessText(closed: boolean, fetchedAt: number | null, tz: string, lang: Lang, tr: ReturnType<typeof useT>): string | null {
  if (closed) return tr('S5.closed');
  if (!fetchedAt) return null;
  const d = new Date(fetchedAt);
  return tr('S5.updatedAt', { date: formatDate(d, tz, lang), time: formatTime(d, tz) });
}

export function Freshness({ text }: { text: string | null }) {
  if (!text) return null;
  return <Txt spec={{ size: FR.freshness.size, lineHeight: FR.freshness.lineHeight, weight: 400 }} tone="secondary" style={{ marginTop: FR.freshness.gapTop }}>{text}</Txt>;
}

/** G0 "< 2 points" box: dashed 1 dp hairline, 120 dp, title + reason. */
export function InsufficientBox({ reason, children }: { reason: string; children?: ReactNode }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <View style={{ minHeight: 120, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: c.border.control, padding: 16, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
      <Txt spec={{ size: 15, lineHeight: 22, weight: 500 }} align="center">{t('B7.insufficient')}</Txt>
      <Txt v="caption" tone="secondary" align="center">{reason}</Txt>
      {children}
    </View>
  );
}

/** Spending change as a whole signed percent ("+15 %", "−12 %", "0 %"), as in the S5 / B7 copy. */
export function signedPct(pct: number, lang: Lang): string {
  const r = Math.round(pct);
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${formatShare(Math.abs(r), lang)}`;
}

/**
 * C5 change for spending: up = `loss` + trending-up, down = `gain` +
 * trending-down, 0 = neutral without icon. Returns the colour too.
 */
export function useSpendChange() {
  const { c } = useTheme();
  return (pct: number | null, lang: Lang) => {
    if (pct === null) return { text: null as string | null, colour: c.text.secondary, icon: null as 'trending-up' | 'trending-down' | null, dir: 0 };
    const text = signedPct(pct, lang);
    const r = Math.round(pct);
    return r > 0 ? { text, colour: c.loss, icon: 'trending-up' as const, dir: 1 }
      : r < 0 ? { text, colour: c.gain, icon: 'trending-down' as const, dir: -1 }
      : { text, colour: c.text.secondary, icon: null, dir: 0 };
  };
}

/** Table sheet rows (G3 / G5 "Voir en tableau"): first column flexible, the others right-aligned. */
export function TableRow({ cells, head, leading }: { cells: (string | ReactNode)[]; head?: boolean; leading?: ReactNode }) {
  const { c } = useTheme();
  const large = useLargeFont();
  const spec = head ? { size: 12, lineHeight: 16, weight: 500 } : { size: 13, lineHeight: 18, weight: 400 };
  const [first, ...rest] = cells;
  return (
    <View accessible={!head} style={{ flexDirection: large ? 'column' : 'row', alignItems: large ? 'flex-start' : 'center', gap: large ? 2 : 8,
      paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border.hairline }}>
      <View style={{ flex: large ? undefined : 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 }}>
        {leading}
        {typeof first === 'string' ? <Txt spec={spec} tone={head ? 'secondary' : 'primary'} numberOfLines={large ? undefined : 1} style={{ flexShrink: 1 }}>{first}</Txt> : first}
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {rest.map((x, i) => (
          <View key={i} style={{ width: large ? undefined : 70, alignItems: large ? 'flex-start' : 'flex-end' }}>
            {typeof x === 'string' ? <Txt spec={{ ...spec, weight: head ? 500 : 600, tabular: true }} tone={head ? 'secondary' : 'primary'} align={large ? 'left' : 'right'}>{x}</Txt> : x}
          </View>
        ))}
      </View>
    </View>
  );
}

export function TableSheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return <Sheet open={open} onClose={onClose} title={title} size="tall"><View style={{ paddingBottom: 24 }}>{children}</View></Sheet>;
}

/**
 * C5 hero / large amount with the currency smaller and grey: hero 34/42 +
 * "F CFA" 18/24 SemiBold `text.secondary`; large 22/28 + short "F" 13/18.
 */
export function SplitAmount({ text, kind, large }: { text: string; kind: 'hero' | 'large'; large?: boolean }) {
  const m = /^(.*?)(\s?(?:F CFA|F|€))$/.exec(text);
  const main = m ? m[1] : text;
  const unit = m ? m[2].trim() : '';
  const shown = kind === 'large' && unit === 'F CFA' ? 'F' : unit;
  return (
    <Txt v={kind === 'hero' ? 'amountHero' : 'amountLarge'} numberOfLines={large ? 2 : 1}>
      {main}
      {shown ? <Txt spec={kind === 'hero' ? { size: 18, lineHeight: 24, weight: 600 } : { size: 13, lineHeight: 18, weight: 600 }} tone="secondary">{`\u00a0${shown}`}</Txt> : null}
    </Txt>
  );
}

const ARTICLE_FR: Record<string, string> = {
  groceries: 'les courses', transport: 'le transport', restaurant: 'le restaurant', housing: 'le logement', bills: 'les factures',
  health: 'la santé', education: "l'éducation", leisure: 'les loisirs', income: 'les revenus', savings: "l'épargne",
  transfers: 'les transferts', other: 'les autres dépenses',
};
/** Category inside a sentence: FR with its article for the defaults ("le logement"), else the name in lower case. */
export function inSentence(id: string, name: string, lang: Lang): string {
  if (lang === 'fr') return ARTICLE_FR[id] ?? name;
  return ARTICLE_FR[id] ? name.toLocaleLowerCase('en') : name;
}
