/**
 * O15b consent → O15c linking / done / failed (delegated D13/B24, composed
 * from B19 step screen + B20-style key-value card + C14 tag). Calls Edge
 * `provider-link-start` then `provider-link-complete` (API.md §2.1, B2);
 * the first full sync runs server-side before the answer.
 */
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { StepScreen, useToast } from '../../ui';
import { ConsentCard, DoneCard } from '../../screens/accounts/LinkPieces';
import { useT, type StringKey } from '../../i18n';
import { useApp } from '../../state/app';
import { useSharedData } from '../../state/data';
import { linkReducer, type Consent, type LinkedAccount } from '../../lib/accounts';

/** First full sync of a year of history can take a while on the free tier. */
const COMPLETE_TIMEOUT_MS = 60_000;

export default function LinkConsent() {
  const t = useT();
  const { api } = useApp();
  const d = useSharedData();
  const toast = useToast();
  const { institution, name } = useLocalSearchParams<{ institution: string; name?: string }>();
  const [s, send] = useReducer(linkReducer, { step: 'starting' });
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  // starting: create the pending link (consent descriptor)
  useEffect(() => {
    if (s.step !== 'starting') return;
    api.fn<{ link_id: string; consent: Consent }>('provider-link-start', { institution, scopes: ['balances', 'transactions'] })
      .then((r) => live.current && send({ type: 'started', linkId: r.link_id, consent: r.consent }))
      .catch((error) => live.current && send({ type: 'error', error }));
  }, [s.step, api, institution]);

  // linking: answer yes; the server links, syncs, then answers
  const linkId = s.step === 'linking' ? s.linkId : null;
  useEffect(() => {
    if (!linkId) return;
    api.fn<{ status: string; new_count?: number; accounts: LinkedAccount[] }>('provider-link-complete', { link_id: linkId, approve: true }, COMPLETE_TIMEOUT_MS)
      .then((r) => {
        void d?.refresh();
        if (live.current) send({ type: 'completed', accounts: r.accounts, newCount: r.new_count ?? 0 });
      })
      .catch((error) => live.current && send({ type: 'error', error }));
  }, [linkId, api, d]);

  const toAccounts = useCallback(() => {
    void d?.refresh();
    router.dismissTo('/accounts');
  }, [d]);

  const decline = () => {
    if (s.step === 'consent') {
      // revoke the pending link (best effort: an unanswered link expires server-side)
      api.fn('provider-link-complete', { link_id: s.linkId, approve: false }).catch(() => {});
      send({ type: 'declined' });
    }
    toast.show({ text: t('O15b.declined') });
    router.back();
  };

  const back = () => router.back();

  if (s.step === 'starting' || s.step === 'declined') {
    return <StepScreen key="starting" icon="link" title={t('O15b.title', { name: name ?? '' })} text={t('O15b.text')}
      primaryLabel={t('O15b.primary')} onPrimary={() => {}} primaryLoading onBack={back} />;
  }
  if (s.step === 'consent') {
    return <StepScreen key="consent" icon="link" title={t('O15b.title', { name: s.consent.institution_name })} text={t('O15b.text')}
      slot={<ConsentCard c={s.consent} />} primaryLabel={t('O15b.primary')} onPrimary={() => send({ type: 'approve' })}
      secondary={{ label: t('O15b.decline'), onPress: decline }} onBack={decline} />;
  }
  if (s.step === 'linking') {
    return <StepScreen key="linking" icon="link" title={t('O15c.linking', { name: s.consent.institution_name })} text={t('O15c.linkingText')}
      slot={<ConsentCard c={s.consent} />} primaryLabel={t('O15b.primary')} onPrimary={() => {}} primaryLoading />;
  }
  if (s.step === 'done') {
    return <StepScreen key="done" icon="circle-check-big" title={t('O15c.done.title')}
      text={s.newCount > 0 ? t('O15c.done.text', { n: s.newCount }) : t('O15c.done.text0')}
      slot={s.accounts.length ? <DoneCard accounts={s.accounts} /> : undefined}
      primaryLabel={t('O15c.done.primary')} onPrimary={toAccounts} />;
  }
  // failed
  return <StepScreen key={`failed-${s.reason}`} icon={s.reason === 'offline' ? 'wifi-off' : 'circle-alert'} tone="warning"
    title={t('O15c.fail.title')} text={t(`O15c.fail.${s.reason}` as StringKey)}
    primaryLabel={s.reason === 'too_many' || s.reason === 'not_pending' ? t('O15c.done.primary') : t('failed.retry')}
    onPrimary={s.reason === 'too_many' || s.reason === 'not_pending' ? toAccounts : () => send({ type: 'retry' })}
    secondary={s.reason === 'too_many' || s.reason === 'not_pending' ? undefined : { label: t('O15c.done.primary'), onPress: toAccounts }}
    onBack={() => router.back()} />;
}
