/** Gallery: O13 card flow (B8.9) at 360 × 800 with public test numbers only.
 * Query v=intro|camera|scan|timeout|found|manual|denied|bank|done|doneAmex|bench (+ scheme / lang / scale). */
import { useState } from 'react';
import { useT } from '../../i18n';
import { StepScreen } from '../../ui';
import { useGalleryParams } from '../../dev/GalleryFrame';
import { BankView, BenchView, DoneView, FakeCamera, ManualView, ScanView, type BenchCond, type BenchTry } from '../../screens/card/CardViews';
import { maskPan } from '../../lib/cardscan';

const noop = () => {};
const TRIES: BenchTry[] = [
  { cond: 'indoor', ok: true, ms: 2400 }, { cond: 'indoor', ok: true, ms: 3100 }, { cond: 'indoor', ok: false, ms: null, why: 'timeout' },
  { cond: 'day', ok: true, ms: 1800 },
];

export default function CardGallery() {
  const q = useGalleryParams();
  const t = useT();
  const [cond, setCond] = useState<BenchCond>('indoor');
  const v = q.v ?? 'intro';
  if (v === 'intro') return <StepScreen icon="credit-card" title={t('O13a.title')} text={t('O13a.text')} primaryLabel={t('O13a.primary')} onPrimary={noop} secondary={{ label: t('later'), onPress: noop }} onBack={noop} />;
  if (v === 'camera') return <StepScreen icon="camera" title={t('O13b.title')} text={t('O13b.text')} primaryLabel={t('O13b.primary')} onPrimary={noop} secondary={{ label: t('O13b.secondary'), onPress: noop }} onBack={noop} />;
  if (v === 'scan' || v === 'timeout' || v === 'found') {
    return <ScanView camera={<FakeCamera />} found={v === 'found' ? maskPan('4111111111111111') : null} timedOut={v === 'timeout'}
      onConfirm={noop} onFix={noop} onManual={noop} onClose={noop} />;
  }
  if (v === 'manual' || v === 'denied') {
    return <ManualView initial={v === 'manual' ? '4111 1111 1111 1112' : ''} denied={v === 'denied' ? 'never' : null} onSubmit={noop} onBack={noop} onSettings={noop} />;
  }
  if (v === 'bank') return <BankView last4="1111" banks={[{ id: 'banque_baobab', name: 'Banque Baobab' }, { id: 'banque_fleuve', name: 'Banque du Fleuve' }]} onPick={noop} onBack={noop} />;
  if (v === 'done') return <DoneView brand="visa" last4="1111" bank={{ id: 'banque_baobab', name: 'Banque Baobab' }} onDone={noop} />;
  if (v === 'doneAmex') return <DoneView brand="amex" last4="0005" bank={null} onDone={noop} />;
  return <BenchView camera={<FakeCamera />} last4="1111" onLast4={noop} cond={cond} onCond={setCond} running={false} onStart={noop} onStop={noop}
    tries={TRIES} onReset={noop} onBack={noop} />;
}
