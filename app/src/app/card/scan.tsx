/** O13c live scan (B24 viewfinder). Screenshots and the recents preview are blocked here. */
import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { CameraView } from 'expo-camera';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { FakeCamera, ScanView } from '../../screens/card/CardViews';
import { maskPan } from '../../lib/cardscan';
import { clearPan, heldPan, holdPan, leaveCard, useSaveCard } from '../../state/card';
import { useCardScanner } from '../../state/cardScan';
import { ocrSupported, type CameraLike } from '../../lib/platform/ocr';

export default function CardScan() {
  usePreventScreenCapture();
  const cam = useRef<CameraLike | null>(null);
  const [ready, setReady] = useState(false);
  const [found, setFound] = useState<string | null>(null);
  const { save } = useSaveCard();
  const [timedOut, setTimedOut] = useState(false);
  useCardScanner(cam, ocrSupported && ready && !found, {
    onRead: (pan) => { holdPan(pan, 'ocr'); setFound(maskPan(pan)); },
    onTimeout: () => setTimedOut(true),
  });
  return (
    <ScanView
      camera={ocrSupported
        ? <CameraView ref={(r) => { cam.current = r as unknown as CameraLike | null; }} style={{ flex: 1 }} facing="back" animateShutter={false}
            mute onCameraReady={() => setReady(true)} />
        : <FakeCamera />}
      found={found} timedOut={timedOut} unsupported={!ocrSupported}
      onConfirm={() => void save()}
      onFix={() => router.replace({ pathname: '/card/manual', params: { prefill: heldPan() ? '1' : '' } })}
      onManual={() => { clearPan(); router.replace('/card/manual'); }}
      onClose={() => leaveCard()} />
  );
}
