/**
 * B12 "?" sheet for P8 / P9 figures (blocks/b12-help-sheet.md): C9 short
 * sheet with definition + the user's figure + how to read it, the neutral
 * Faible · Moyen · Élevé scale (risk figures only, no colour), and
 * "En savoir plus" → tall method sheet (Le calcul en mots, Données utilisées,
 * Limites, folded Formule). Stacks over the short one.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../../theme';
import { Button, Icon, Sheet, Txt } from '../../ui';
import { useT } from '../../i18n';
import { level, scalePos, type ScaleKind } from '../../lib/risk';

export type HelpContent = {
  title: string;
  sentences: string[];
  scale?: { kind: ScaleKind; pct: number; text: string } | null;
  method?: { words: string; rows: [string, string][]; dataText?: string; limits: string; formula?: string; past?: boolean } | null;
};

export function FigureHelp({ help, onClose, initialMethod }: { help: HelpContent | null; onClose: () => void; initialMethod?: boolean }) {
  const t = useT();
  const [method, setMethod] = useState(!!initialMethod);
  const h = help;
  return (
    <>
      <Sheet open={!!h} title={h?.title ?? ''} onClose={() => { setMethod(false); onClose(); }}>
        {h ? (
          <View style={{ paddingBottom: 8 }}>
            {h.sentences.map((s, i) => (
              <Txt key={i} v="body" tone={i === 0 ? 'primary' : 'secondary'} style={{ marginTop: i ? 10 : 0 }}>{s}</Txt>
            ))}
            {h.scale ? <View style={{ marginTop: 22 }}><Scale {...h.scale} /></View> : null}
            {h.method ? (
              <Button variant="text" label={t('B12.more')} onPress={() => setMethod(true)} block={false} style={{ alignSelf: 'flex-start', marginLeft: -12, marginTop: 12 }} />
            ) : null}
          </View>
        ) : null}
      </Sheet>
      <Sheet open={!!h && !!h.method && method} size="tall" title={h ? t('B12.methodTitle', { w: h.title }) : ''} onClose={() => setMethod(false)}>
        {h?.method ? <Method m={h.method} /> : null}
      </Sheet>
    </>
  );
}

function SectionTitle({ text }: { text: string }) {
  return <Txt spec={{ size: 13, lineHeight: 18, weight: 600 }} tone="secondary" accessibilityRole="header" style={{ marginTop: 20, marginBottom: 8 }}>{text}</Txt>;
}

export function Method({ m }: { m: NonNullable<HelpContent['method']> }) {
  const { c } = useTheme();
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ paddingBottom: 24 }}>
      <SectionTitle text={t('B12.words')} />
      <Txt v="body">{m.words}</Txt>
      <SectionTitle text={t('B12.data')} />
      {m.dataText ? <Txt v="body">{m.dataText}</Txt> : null}
      {m.rows.map(([k, v]) => (
        <View key={k} accessible accessibilityLabel={`${k}, ${v}`} style={{ flexDirection: 'row', gap: 12, minHeight: 44, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: c.border.hairline }}>
          <Txt v="body" tone="secondary" style={{ width: 110 }}>{k}</Txt>
          <Txt v="body" style={{ flex: 1, textAlign: 'right' }}>{v}</Txt>
        </View>
      ))}
      <SectionTitle text={t('B12.limits')} />
      <Txt v="body" tone="secondary">{m.limits}</Txt>
      {m.past !== false ? <Txt v="body" tone="secondary" style={{ marginTop: 6 }}>{t('B12.past')}</Txt> : null}
      {m.formula ? (
        <View style={{ marginTop: 20, borderTopWidth: 1, borderTopColor: c.border.hairline }}>
          <Pressable onPress={() => setOpen((x) => !x)} accessibilityRole="button" accessibilityState={{ expanded: open }}
            style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center' }}>
            <Txt spec={{ size: 15, lineHeight: 22, weight: 600 }} style={{ flex: 1 }}>{t('B12.formula')}</Txt>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color={c.text.secondary} />
          </Pressable>
          {open ? (
            <View style={{ borderLeftWidth: 2, borderLeftColor: c.border.control, padding: 12 }}>
              <Txt v="body" tone="secondary">{m.formula}</Txt>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Neutral 3-level scale: track 3 × 6 dp segments, 12 dp marker, value above, labels under; no colour. */
export function Scale({ kind, pct, text }: { kind: ScaleKind; pct: number; text: string }) {
  const { c, scheme } = useTheme();
  const t = useT();
  const [w, setW] = useState(0);
  const lv = level(kind, pct);
  const x = scalePos(kind, pct) * w;
  const track = scheme === 'dark' ? '#333333' : '#E0E0E0';
  const name = (l: 'low' | 'mid' | 'high') => t(`B12.level.${l}`);
  const valueW = 72;
  return (
    <View accessible accessibilityLabel={t('B12.scaleA11y', { level: name(lv).toLowerCase(), v: text })}>
      <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: 18 }}>
        {w ? <Txt spec={{ size: 13, lineHeight: 18, weight: 600, tabular: true }} fixed numberOfLines={1}
          style={{ position: 'absolute', width: valueW, left: Math.max(0, Math.min(w - valueW, x - valueW / 2)), textAlign: x < valueW / 2 ? 'left' : x > w - valueW / 2 ? 'right' : 'center' }}>{text}</Txt> : null}
      </View>
      <View style={{ height: 12, marginTop: 4, justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {[0, 1, 2].map((i) => <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: track }} />)}
        </View>
        {w ? <View style={{ position: 'absolute', left: Math.max(0, Math.min(w - 12, x - 6)), width: 12, height: 12, borderRadius: 6,
          backgroundColor: c.text.primary, borderWidth: 2, borderColor: c.surface2 }} /> : null}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 6 }}>
        {(['low', 'mid', 'high'] as const).map((l, i) => (
          <Txt key={l} spec={{ size: 13, lineHeight: 18, weight: l === lv ? 600 : 400 }} tone={l === lv ? 'primary' : 'secondary'}
            style={{ flex: 1, textAlign: i === 0 ? 'left' : i === 1 ? 'center' : 'right' }}>{name(l)}</Txt>
        ))}
      </View>
    </View>
  );
}
