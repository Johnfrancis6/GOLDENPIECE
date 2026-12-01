/** O13b Camera rationale (B19): the OS prompt comes only here, in context (ARCHITECTURE §6.2).
 * Granted → O13c; denied → O13e manual (with a settings link once "never ask" is set). */
import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { useCameraPermissions } from 'expo-camera';
import { useT } from '../../i18n';
import { StepScreen } from '../../ui';
import { ocrSupported } from '../../lib/platform/ocr';

export default function CardCamera() {
  const t = useT();
  const [perm, ask] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  // already granted (second visit) or no OCR here (web): skip the explanation
  useEffect(() => {
    if (!ocrSupported) { router.replace('/card/manual'); return; }
    if (perm?.granted) router.replace('/card/scan');
  }, [perm?.granted]);
  const allow = async () => {
    setBusy(true);
    const r = await ask().catch(() => null);
    setBusy(false);
    if (r?.granted) router.replace('/card/scan');
    else router.replace({ pathname: '/card/manual', params: { denied: r && !r.canAskAgain ? 'never' : 'once' } });
  };
  return (
    <StepScreen icon="camera" title={t('O13b.title')} text={t('O13b.text')}
      primaryLabel={t('O13b.primary')} primaryLoading={busy} onPrimary={() => void allow()}
      secondary={{ label: t('O13b.secondary'), onPress: () => router.replace('/card/manual') }}
      onBack={() => router.back()} />
  );
}
