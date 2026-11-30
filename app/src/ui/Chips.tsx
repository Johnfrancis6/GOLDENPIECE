/** C14 tag + C13 chips (components/tags-score.md, chips-choice-progress.md). */
import { Pressable, View } from 'react-native';
import { T, useTheme } from '../theme';
import { Icon, Txt, type IconName } from './base';

const TG = T.component.tag;
const CH = T.component.chip;

/** C14 tag: 4 dp radius pill, 12/16 SemiBold ("simulation", "Démo", "En attente"). */
export function Tag({ label, tone = 'neutral', icon }: { label: string; tone?: 'neutral' | 'brand' | 'loss'; icon?: IconName }) {
  const { scheme } = useTheme();
  const k = TG[scheme][tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: TG.gap, borderRadius: TG.radius,
      paddingHorizontal: TG.paddingX, paddingVertical: TG.paddingY, backgroundColor: k.fill }}>
      {icon ? <Icon name={icon} size={TG.icon.size} stroke={TG.icon.stroke} color={k.text} /> : null}
      <Txt spec={TG.label} color={k.text}>{label}</Txt>
    </View>
  );
}

/**
 * C13 chip, 36 dp (48 dp target). `multi` shows the leading check when
 * selected; `menu` adds a trailing chevron (opens a sheet).
 */
export function Chip({ label, selected, onPress, multi, menu, a11yLabel }: {
  label: string; selected?: boolean; onPress: () => void; multi?: boolean; menu?: boolean; a11yLabel?: string;
}) {
  const { c, scheme } = useTheme();
  const sel = CH.selected[scheme];
  const fg = selected ? sel.text : c.text.primary;
  return (
    <Pressable onPress={onPress} accessibilityRole={multi ? 'checkbox' : 'button'} accessibilityState={multi ? { checked: !!selected } : { selected: !!selected }}
      accessibilityLabel={a11yLabel ?? label} hitSlop={6}
      style={({ pressed }) => ({
        minHeight: CH.height, borderRadius: CH.height / 2, flexDirection: 'row', alignItems: 'center', gap: 4,
        paddingLeft: selected && multi ? 10 : CH.paddingX, paddingRight: menu ? 10 : CH.paddingX,
        backgroundColor: selected ? sel.fill : c.surface3, opacity: pressed ? 0.8 : 1,
      })}>
      {selected && multi ? <Icon name="check" size={CH.selected.check.size} color={fg} /> : null}
      <Txt spec={CH.label} weight={selected ? 600 : 500} color={fg} numberOfLines={1}>{label}</Txt>
      {menu ? <Icon name="chevron-down" size={16} color={fg} /> : null}
    </Pressable>
  );
}
