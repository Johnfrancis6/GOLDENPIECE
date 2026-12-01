/**
 * L2 B13 "C'est bien vous ?" and L3 B14 "Votre banque a été prévenue" (B8.5),
 * full screens with pinned buttons (stacked, they stay pinned at 200 %).
 *  - B13: C15 badge, title, calm line, operation card (C21 40, amountLarge,
 *    Date / Compte lines), "Pourquoi cette question ?" ≤ 3 reasons, "Voir le
 *    détail du score" (B15), hint + Oui / Non; answered elsewhere → C8 info +
 *    "Fermer"; answered here / closed → "Fermer" only (history, read-only).
 *  - B14: badge, title, calm line, B4 compact operation, C22 timeline, C8 info
 *    advice, "Pourquoi cette alerte ?", "Appeler ma banque" (only with a phone)
 *    + "Fermer" (primary after a legit decision or without a phone).
 */
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { Banner, Button, Card, Icon, TopBar, Txt, useLargeFont, type IconName } from '../../ui';
import { useT } from '../../i18n';
import { formatDate, formatMoney, formatTime } from '../../lib/format';
import { answeredElsewhere, bandOf, bankSteps, topReasons, type AlertDetail as Alert } from '../../lib/alerts';
import { Monogram, ScoreBadge, Timeline, phraseText } from './AlertPieces';

const M = T.layout.screenMargin;
const IY = T.block.isItYou;

function Frame({ onBack, banner, children, footer }: { onBack: () => void; banner?: ReactNode; children: ReactNode; footer: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={onBack} />
      {banner ? <View style={{ paddingHorizontal: M, paddingBottom: 8 }}>{banner}</View> : null}
      <ScrollView contentContainerStyle={{ paddingHorizontal: M, paddingBottom: 24 }}>{children}</ScrollView>
      <View style={{ paddingHorizontal: M, paddingTop: 8, paddingBottom: insets.bottom + 16, gap: 8 }}>{footer}</View>
    </View>
  );
}

function when(iso: string, tz: string, lang: 'fr' | 'en') {
  const d = new Date(iso);
  return `${formatDate(d, tz, lang, true)}, ${formatTime(d, tz)}`;
}

function KV({ k, v }: { k: string; v: string }) {
  const { c } = useTheme();
  const large = useLargeFont();
  return (
    <View accessible accessibilityLabel={`${k}, ${v}`} style={{ flexDirection: large ? 'column' : 'row', justifyContent: 'space-between', gap: large ? 2 : 12,
      borderTopWidth: 1, borderTopColor: c.border.hairline, paddingVertical: 10 }}>
      <Txt spec={IY.card.keyValue} tone="secondary">{k}</Txt>
      <Txt spec={{ ...IY.card.keyValue, weight: 500 }} style={{ flexShrink: 1, textAlign: large ? 'left' : 'right' }}>{v}</Txt>
    </View>
  );
}

export type IsItYouProps = {
  a: Alert; hidden: boolean; tz: string; deviceId: string | null; pending: boolean; busy: 'me' | 'not_me' | null;
  gate: 'none' | 'system' | 'pin'; offline: boolean;
  /** design N §5: opened from the notification's Oui / Non — that button highlighted, the other dimmed */
  preselect?: 'me' | 'not_me' | null;
  onBack: () => void; onYes: () => void; onNo: () => void; onWhy: () => void;
};

export function IsItYou(p: IsItYouProps) {
  const { c } = useTheme();
  const t = useT();
  const a = p.a;
  const tx = a.tx;
  const elsewhere = answeredElsewhere(a, p.deviceId);
  const canAnswer = a.status === 'awaiting_user' && !a.answered && !p.pending;
  const op = tx?.op_type ? t(`op.${tx.op_type}` as never) : '';
  const amt = tx ? formatMoney({ m: -Number(tx.amount.m), c: tx.amount.c }, t.lang, { hidden: p.hidden }) : '';
  const reasons = topReasons(a.reasons);
  const answerWord = a.answered?.answer === 'not_me' ? t('B13.no') : t('B13.yes');
  const footer = canAnswer ? (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' }}>
        <Icon name={p.gate === 'pin' ? 'lock-keyhole' : 'fingerprint'} size={16} color={c.text.secondary} />
        <Txt spec={IY.buttons.hint} tone="secondary">{p.gate === 'pin' ? t('B13.hintCode') : t('B13.hint')}</Txt>
      </View>
      <View style={{ opacity: p.preselect === 'not_me' ? 0.4 : 1 }}>
        <Button variant={p.preselect === 'not_me' ? 'secondary' : 'primary'} label={t('B13.yes')} onPress={p.onYes} loading={p.busy === 'me'} disabled={!!p.busy} />
      </View>
      <View style={{ opacity: p.preselect === 'me' ? 0.4 : 1 }}>
        <Button variant={p.preselect === 'not_me' ? 'primary' : 'secondary'} label={t('B13.no')} onPress={p.onNo} loading={p.busy === 'not_me'} disabled={!!p.busy} />
      </View>
    </>
  ) : <Button variant="secondary" label={t('B13.close')} onPress={p.onBack} />;
  return (
    <Frame onBack={p.onBack} banner={p.offline ? <Banner kind="warning" text={t('state.offline')} /> : undefined} footer={footer}>
      <View style={{ marginTop: 8 }}><ScoreBadge band={bandOf(a)} /></View>
      <Txt v="titleScreen" accessibilityRole="header" style={{ marginTop: 8 }}>{t('B13.title')}</Txt>
      <Txt v="caption" tone="secondary" style={{ marginTop: 4 }}>{t('B13.calm')}</Txt>
      {tx ? (
        <Card style={{ marginTop: 20 }}>
          <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Monogram name={tx.cp_name ?? op} size={40} />
            <View style={{ flex: 1 }}>
              <Txt v="bodyStrong">{tx.cp_name || op}</Txt>
              {op && tx.cp_name ? <Txt v="caption" tone="secondary">{op}</Txt> : null}
            </View>
          </View>
          <Txt v="amountLarge" style={{ marginTop: 12, marginBottom: 8 }}>{amt}</Txt>
          <KV k={t('B13.date')} v={when(tx.booking_ts, p.tz, t.lang)} />
          {tx.account ? <KV k={t('B13.account')} v={tx.account.display_name} /> : null}
        </Card>
      ) : null}
      {reasons.length ? (
        <View style={{ marginTop: 24 }}>
          <Txt spec={{ size: 15, lineHeight: 22, weight: 600 }} accessibilityRole="header">{t('B13.why')}</Txt>
          {reasons.map((r, i) => (
            <View key={i} accessible style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
              <Icon name={r.icon as IconName} size={IY.reasons.icon} color={c.text.secondary} />
              <Txt spec={IY.reasons.text} style={{ flex: 1 }}>{phraseText(r.phrase, t)}</Txt>
            </View>
          ))}
        </View>
      ) : null}
      <Button variant="text" label={t('B13.detail')} onPress={p.onWhy} block={false} style={{ alignSelf: 'flex-start', marginLeft: -12, marginTop: 8 }} />
      {elsewhere && a.answered ? (
        <View style={{ marginTop: 8 }}>
          <Banner kind="info" text={t('B13.answered', { answer: answerWord, time: formatTime(new Date(a.answered.at), p.tz) })} />
        </View>
      ) : null}
    </Frame>
  );
}

export type BankNotifiedProps = {
  a: Alert; hidden: boolean; tz: string; offline: boolean; fetchedAt: number | null;
  onBack: () => void; onCall: () => void; onWhy: () => void;
};

export function BankNotified(p: BankNotifiedProps) {
  const t = useT();
  const large = useLargeFont();
  const a = p.a;
  const tx = a.tx;
  const bank = a.bank?.name ?? t('B14.yourBank');
  const phone = a.bank?.phone ?? null;
  const decided = a.status === 'decided_legit' ? 'legit' : a.status === 'decided_fraud' ? 'fraud' : null;
  const op = tx?.op_type ? t(`op.${tx.op_type}` as never) : '';
  const amt = tx ? formatMoney({ m: -Number(tx.amount.m), c: tx.amount.c }, t.lang, { row: true, hidden: p.hidden }) : '';
  const showCall = !!phone && decided !== 'legit';
  const footer = (
    <>
      {showCall ? <Button icon="phone" label={t('B14.call')} a11yLabel={t('B14.callA11y', { bank })} onPress={p.onCall} /> : null}
      <Button variant={showCall ? 'secondary' : 'primary'} label={t('B14.close')} onPress={p.onBack} />
    </>
  );
  return (
    <Frame onBack={p.onBack} banner={p.offline ? <Banner kind="warning" text={t('state.offline')} /> : undefined} footer={footer}>
      <View style={{ marginTop: 8 }}><ScoreBadge band={bandOf(a)} /></View>
      <Txt v="titleScreen" accessibilityRole="header" style={{ marginTop: 8 }}>{t('B14.title')}</Txt>
      <Txt v="caption" tone="secondary" style={{ marginTop: 4 }}>{t('B14.calm')}</Txt>
      {tx ? (
        <Card style={{ marginTop: 20 }}>
          <View accessible style={{ flexDirection: large ? 'column' : 'row', alignItems: large ? 'flex-start' : 'center', gap: large ? 8 : 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: large ? undefined : 1 }}>
              <Monogram name={tx.cp_name ?? op} size={40} />
              <View style={{ flex: 1 }}>
                <Txt v="bodyStrong">{[op, tx.cp_name].filter(Boolean).join(' · ')}</Txt>
                <Txt v="caption" tone="secondary">{when(tx.booking_ts, p.tz, t.lang)}</Txt>
              </View>
            </View>
            <Txt v="amountRow">{amt}</Txt>
          </View>
        </Card>
      ) : null}
      <View style={{ marginTop: 16 }}>
        <Timeline steps={bankSteps(a)} tz={p.tz} bank={bank} />
        {p.offline && p.fetchedAt ? (
          <Txt v="caption" tone="secondary" style={{ marginTop: 8 }}>{t('B14.updated', { time: formatTime(new Date(p.fetchedAt), p.tz) })}</Txt>
        ) : null}
      </View>
      <View style={{ marginTop: 16 }}>
        <Banner kind="info" icon="shield-alert" text={t('B14.advice')} />
      </View>
      <Button variant="text" label={t('B14.why')} onPress={p.onWhy} block={false} style={{ alignSelf: 'flex-start', marginLeft: -12, marginTop: 8 }} />
    </Frame>
  );
}
