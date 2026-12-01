/** O13a Card explanation (B19): why, what is kept, what never is. Offered later, never forced. */
import { router } from 'expo-router';
import { useT } from '../../i18n';
import { StepScreen } from '../../ui';
import { leaveCard } from '../../state/card';

export default function CardIntro() {
  const t = useT();
  return (
    <StepScreen icon="credit-card" title={t('O13a.title')} text={t('O13a.text')}
      primaryLabel={t('O13a.primary')} onPrimary={() => router.push('/card/camera')}
      secondary={{ label: t('later'), onPress: () => leaveCard(1) }} onBack={() => leaveCard(1)} />
  );
}
