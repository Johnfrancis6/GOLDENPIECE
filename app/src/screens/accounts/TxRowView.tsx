/**
 * B3 transaction row (delegated D10, composed from C6 + C21 + C14 + C5):
 * category badge (or payee monogram), payee, "catégorie · HH:MM", amount;
 * pending (PDNG) and flagged (alert) carry a C14 tag under the name.
 * Fixed 64 dp up to 130 % font (FlashList recycling, B21 §8 rule).
 */
import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { T, useTheme } from '../../theme';
import { CategoryBadge, Tag, Txt, initials, institutionColour } from '../../ui';
import { useT } from '../../i18n';
import type { TxRow } from '../../lib/sync';
import { badgeKey, categoryName } from '../../lib/home';
import { formatAmount, formatTime } from '../../lib/format';

const BADGE_TEXT = T.component.badge.institution.text;
const ROW = T.component.listRow;

export const TxRowView = memo(function TxRowView({ r, hidden, tz, onPress }: { r: TxRow; hidden: boolean; tz: string; onPress?: (id: string) => void }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const name = r.cp_name || r.label || t('category.uncategorised');
  const credit = r.cdt_dbt_ind === 'CRDT';
  const amt = formatAmount(credit ? r.amount_minor : -r.amount_minor, r.currency, t.lang, { row: true, signed: credit, hidden });
  const cat = (r.category_id ? categoryName(r.category_id, t.lang) : null) ?? t('category.uncategorised');
  const sub = `${cat} · ${formatTime(new Date(r.booking_ts), tz)}`;
  const pending = r.status === 'PDNG';
  const flagged = !!r.alert_id;
  const a11y = `${name}, ${sub}, ${amt}${pending ? `, ${t('A2.pending')}` : ''}${flagged ? `, ${t('A2.flagged')}` : ''}`;
  return (
    <Pressable onPress={onPress ? () => onPress(r.id) : undefined} disabled={!onPress} accessibilityRole="button" accessibilityLabel={a11y}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: ROW.gap, minHeight: 64, paddingHorizontal: ROW.paddingX, paddingVertical: 8,
        backgroundColor: pressed ? ROW.pressed[scheme] : c.surface1 })}>
      {r.category_id ? <CategoryBadge category={badgeKey(r.category_id)} /> : (
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: institutionColour(name), alignItems: 'center', justifyContent: 'center' }}>
          <Txt fixed spec={{ size: 13, lineHeight: 18, weight: 600 }} color={BADGE_TEXT}>{initials(name)}</Txt>
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt spec={{ size: 15, lineHeight: 22, weight: 500, maxFontSizeMultiplier: 1.3 }} numberOfLines={1}>{name}</Txt>
        {pending || flagged ? (
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
            {pending ? <Tag label={t('A2.pending')} icon="clock" /> : null}
            {flagged ? <Tag label={t('A2.flagged')} tone="loss" icon="shield-alert" /> : null}
          </View>
        ) : <Txt spec={{ ...T.typography.scale.caption, maxFontSizeMultiplier: 1.3 }} tone="secondary" numberOfLines={1}>{sub}</Txt>}
      </View>
      <Txt spec={{ size: 15, lineHeight: 22, weight: 600, tabular: true, maxFontSizeMultiplier: 1.3 }} tone={credit ? 'gain' : 'primary'}
        style={{ opacity: pending ? 0.7 : 1 }}>{amt}</Txt>
    </Pressable>
  );
});
