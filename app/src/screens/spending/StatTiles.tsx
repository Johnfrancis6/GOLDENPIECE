/**
 * B7 — "Ce mois en chiffres" (blocks/b7-stat-tiles.md): 2 × 2 plain C7 tiles
 * (label + "?", value 22/28, one sentence); values neutral, only "Évolution"
 * takes the C5 gain / loss colour (spending down = gain). One column when the
 * font is large. A null figure → "Données insuffisantes" + what is missing.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { T, useTheme } from '../../theme';
import { Icon, Txt, useLargeFont, SkeletonBar } from '../../ui';
import { useT, type StringKey } from '../../i18n';
import { formatAmount, formatShare } from '../../lib/format';
import type { Spending } from '../../lib/spending';
import { HelpButton, HelpSheet, signedPct, useSpendChange } from './Pieces';

const ST = T.block.statTiles;

type Tile = {
  key: 'savings' | 'rav' | 'fixed' | 'change';
  value: string | null;
  unit?: string;
  sentence: string;
  help: string;
  change?: { colour: string; icon: 'trending-up' | 'trending-down' | null };
  a11y: string;
};

export function StatTiles({ s, currency, hidden, prevMonth }: { s: Spending; currency: string; hidden: boolean; prevMonth: string }) {
  const t = useT();
  const large = useLargeFont();
  const change = useSpendChange();
  const [help, setHelp] = useState<Tile | null>(null);
  const ind = s.indicators;
  const amt = (m: number) => formatAmount(m, currency, t.lang, { row: true, hidden });
  const pct = (p: number) => (p < 0 ? `−${formatShare(-p, t.lang)}` : formatShare(p, t.lang));
  const saved = s.income - s.spent;
  const tiles: Tile[] = [
    {
      key: 'savings', value: ind.savings_rate === null ? null : pct(ind.savings_rate),
      sentence: ind.savings_rate === null ? t('B7.missingIncome') : saved < 0 ? t('B7.savingsNeg') : t('B7.savingsSub', { amount: amt(saved) }),
      help: s.income > 0 ? t('B7.help.savings', { saved: amt(Math.max(0, saved)), income: amt(s.income) }) : t('B7.help.savingsNone'), a11y: '',
    },
    {
      key: 'rav', value: ind.reste_a_vivre === null ? null : hidden ? '•••' : formatAmount(ind.reste_a_vivre, currency, t.lang, { row: true }).replace(/\s?F$/, ''),
      unit: 'F', sentence: ind.reste_a_vivre === null ? t('B7.missingIncomeFixed') : t('B7.ravSub'), help: t('B7.help.rav'), a11y: '',
    },
    {
      key: 'fixed', value: ind.fixed_share === null ? null : pct(ind.fixed_share),
      sentence: ind.fixed_share === null ? t('B7.missingIncomeFixed') : t('B7.fixedSub'), help: t('B7.help.fixed'), a11y: '',
    },
    (() => {
      const ch = change(ind.mom_change, t.lang);
      return {
        key: 'change' as const, value: ind.mom_change === null ? null : signedPct(ind.mom_change, t.lang),
        sentence: ind.mom_change === null ? t('B7.missingPrev') : t('B7.changeSub', { month: prevMonth }), help: t('B7.help.change'),
        change: { colour: ch.colour, icon: ch.icon }, a11y: ind.mom_change === null ? '' : ch.dir > 0
          ? t('B7.changeA11yUp', { p: formatShare(Math.abs(Math.round(ind.mom_change)), t.lang) })
          : ch.dir < 0 ? t('B7.changeA11yDown', { p: formatShare(Math.abs(Math.round(ind.mom_change)), t.lang) }) : ch.text ?? '',
      };
    })(),
  ];
  const label = (k: Tile['key']) => t(({ savings: 'B7.savings', rav: 'B7.rav', fixed: 'B7.fixed', change: 'B7.change' } as Record<string, StringKey>)[k]);
  return (
    <View>
      <Txt v="titleSection" accessibilityRole="header" style={{ marginBottom: 12 }}>{t('B7.section')}</Txt>
      <View style={{ flexDirection: large ? 'column' : 'row', flexWrap: large ? 'nowrap' : 'wrap', gap: ST.layout.gap }}>
        {tiles.map((x) => <TileView key={x.key} x={x} label={label(x.key)} large={large} onHelp={() => setHelp(x)} />)}
      </View>
      <HelpSheet open={!!help} title={help ? label(help.key) : ''} text={help?.help ?? ''} onClose={() => setHelp(null)} />
    </View>
  );
}

function TileView({ x, label, large, onHelp }: { x: Tile; label: string; large: boolean; onHelp: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const value = x.value === null
    ? <Txt spec={{ size: 15, lineHeight: 22, weight: 500 }}>{t('B7.insufficient')}</Txt>
    : (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
        {x.change?.icon ? <Icon name={x.change.icon} size={18} color={x.change.colour} /> : null}
        <Txt spec={{ size: 22, lineHeight: 28, weight: 600, tabular: true }} color={x.change ? x.change.colour : undefined}>{x.value}</Txt>
        {x.unit ? <Txt spec={{ size: 13, lineHeight: 18, weight: 600 }} tone="secondary" style={{ alignSelf: 'flex-end', marginBottom: 3 }}>{x.unit}</Txt> : null}
      </View>
    );
  const a11y = `${label}, ${x.value === null ? t('B7.insufficient') : x.a11y || `${x.value}${x.unit ? ' ' + x.unit : ''}`}, ${x.sentence}`;
  return (
    <View style={{ width: large ? '100%' : '48%', flexGrow: 1, flexBasis: large ? 'auto' : '40%', borderRadius: T.component.card.radius,
      backgroundColor: c.surface1, padding: ST.tile.padding, gap: ST.tile.stackGap }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Txt accessible accessibilityLabel={a11y} spec={{ size: 13, lineHeight: 18, weight: 500 }} tone="secondary" style={{ flexShrink: 1 }}>{label}</Txt>
        <HelpButton label={t('B7.helpA11y', { name: label })} onPress={onHelp} />
      </View>
      <View style={{ marginTop: ST.tile.valueTopGap }}>{value}</View>
      <Txt v="caption" tone="secondary" numberOfLines={large ? undefined : 2} importantForAccessibility="no">{x.sentence}</Txt>
    </View>
  );
}

export function StatTilesSkeleton() {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: ST.layout.gap }}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ flexBasis: '40%', flexGrow: 1, borderRadius: 12, backgroundColor: c.surface1, padding: 16, gap: 8 }}>
          <SkeletonBar width={80} height={12} /><SkeletonBar width={64} height={20} /><SkeletonBar width={110} height={12} />
        </View>
      ))}
    </View>
  );
}
