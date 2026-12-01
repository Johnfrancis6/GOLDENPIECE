/**
 * B15 "Pourquoi cette alerte ?" sheet (L4, B8.5): C9 short sheet (tall at
 * 200 %): intro by band, G8 gauge (no number), "Ce qui a compté" ≤ 3 rows by
 * weight with "Compte beaucoup / un peu", "Votre appareil" only when a context
 * flag is set, footer "Comment fonctionne le score ?" → B12-style method sheet.
 * Opened from B13, B14 and A3 (operation detail).
 */
import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Button, Icon, Sheet, Txt, useLargeFont, type IconName } from '../../ui';
import { useT } from '../../i18n';
import { T, useTheme } from '../../theme';
import { bandOf, deviceLines, whyRows, type AlertDetail } from '../../lib/alerts';
import { useAlertDetail } from '../../state/alerts';
import { Method } from '../placements/FigureHelp';
import { Gauge, phraseText } from './AlertPieces';

const WS = T.block.whySheet;

function Section({ text }: { text: string }) {
  return <Txt spec={{ size: 13, lineHeight: 18, weight: 600 }} tone="secondary" accessibilityRole="header" style={{ marginTop: 24, marginBottom: 12 }}>{text}</Txt>;
}

export function WhySheet({ a, open, onClose }: { a: AlertDetail | null; open: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const large = useLargeFont();
  const { width } = useWindowDimensions();
  const [method, setMethod] = useState(false);
  const band = a ? bandOf(a) : 'normal';
  const sb = a?.score_breakdown;
  const rows = a ? whyRows(sb?.reasons ?? a.reasons, sb?.bumps ?? [], a.score) : [];
  const dev = deviceLines(sb?.bumps ?? []);
  const intro = band === 'notified' ? t('B15.intro70') : band === 'confirm' ? t('B15.intro40') : t('B15.introNormal');
  return (
    <>
      <Sheet open={open} size={large ? 'tall' : 'short'} title={t('B15.title')} onClose={() => { setMethod(false); onClose(); }}>
        {a ? (
          <View style={{ paddingBottom: 8 }}>
            <Txt spec={WS.intro} tone="secondary">{intro}</Txt>
            <View style={{ marginTop: 16 }}>
              <Gauge score={a.score} band={band} width={Math.min(width, 480) - 40} />
            </View>
            {band !== 'normal' || rows.length ? (
              <>
                <Section text={t('B15.reasons')} />
                {rows.length ? rows.map((r, i) => {
                  const text = phraseText(r.phrase, t);
                  const w = r.high ? t('B15.weightHigh') : t('B15.weightLow');
                  return (
                    <View key={i} accessible accessibilityLabel={`${text}. ${w}`} style={{ flexDirection: 'row', gap: 12, marginTop: i ? 12 : 0 }}>
                      <Icon name={r.icon as IconName} size={20} color={c.text.secondary} />
                      <View style={{ flex: 1 }}>
                        <Txt spec={WS.reasons.text}>{text}</Txt>
                        <Txt spec={{ size: 12, lineHeight: 16, weight: r.high ? 500 : 400 }} tone={r.high ? 'primary' : 'secondary'}>{w}</Txt>
                      </View>
                    </View>
                  );
                }) : <Txt spec={WS.reasons.text} tone="secondary">{t('B15.none')}</Txt>}
              </>
            ) : null}
            {dev.length ? (
              <>
                <Section text={t('B15.device')} />
                {dev.map((d, i) => (
                  <View key={d.key} accessible style={{ flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: i ? 10 : 0 }}>
                    <Icon name={d.icon as IconName} size={20} color={c.text.secondary} />
                    <Txt spec={WS.reasons.text} style={{ flex: 1 }}>{t(d.key)}</Txt>
                  </View>
                ))}
              </>
            ) : null}
            <Button variant="text" label={t('B15.method')} onPress={() => setMethod(true)} block={false}
              style={{ alignSelf: 'flex-start', marginLeft: -12, marginTop: 16 }} />
          </View>
        ) : (
          <Txt v="body" tone="secondary" style={{ paddingVertical: 24 }}>{t('B15.loading')}</Txt>
        )}
      </Sheet>
      <Sheet open={open && method} size="tall" title={t('B15.methodTitle')} onClose={() => setMethod(false)}>
        <Method m={{ words: t('B15.methodWords'), rows: [], dataText: t('B15.methodData'), limits: t('B15.methodLimits'), past: false }} />
      </Sheet>
    </>
  );
}

/** B15 for an alert id (A3 "Pourquoi cette alerte ?"): loads `get_alert` itself. */
export function WhySheetFor({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const { data } = useAlertDetail(id);
  return <WhySheet a={data} open={open} onClose={onClose} />;
}
