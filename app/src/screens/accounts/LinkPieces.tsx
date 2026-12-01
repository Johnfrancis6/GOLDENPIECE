/** O15b / O15c pieces (composed): B20-style consent card, linked-accounts card. */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { InstitutionBadge, ListCard, Tag, Txt } from '../../ui';
import { useT } from '../../i18n';
import type { Consent, LinkedAccount } from '../../lib/accounts';

/** B20-style key-value card: source (with "simulation"), what is shared, history. */
export function ConsentCard({ c }: { c: Consent }) {
  const t = useT();
  const scopes = c.scopes.map((x) => (x === 'balances' ? t('O15b.balances') : x === 'transactions' ? t('O15b.transactions') : x)).join(', ');
  const hist = c.history_days > 0 ? t('O15b.historyDays', { n: c.history_days }) : t('O15b.historyNew');
  return (
    <ListCard inset="none">
      <KV k={t('O15b.source')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <InstitutionBadge id={c.institution} name={c.institution_name} size="small" />
          <Txt v="bodyStrong" style={{ flexShrink: 1 }}>{c.institution_name}</Txt>
        </View>
        {c.simulated ? <View style={{ marginTop: 6 }}><Tag label={t('O15b.simulated')} /></View> : null}
      </KV>
      <KV k={t('O15b.what')}><Txt v="body">{scopes}</Txt></KV>
      <KV k={t('O15b.history')}><Txt v="body">{hist}</Txt></KV>
    </ListCard>
  );
}

export function KV({ k, children }: { k: string; children: ReactNode }) {
  return (
    <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 4 }}>
      <Txt v="caption" tone="secondary">{k}</Txt>
      {children}
    </View>
  );
}

export function DoneCard({ accounts }: { accounts: LinkedAccount[] }) {
  return (
    <ListCard>
      {accounts.map((a) => (
        <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 56 }}>
          <InstitutionBadge id={a.institution} name={a.display_name} />
          <Txt v="body" style={{ flex: 1 }} numberOfLines={2}>{a.display_name}</Txt>
        </View>
      ))}
    </ListCard>
  );
}
