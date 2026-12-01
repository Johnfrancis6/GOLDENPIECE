/** OCR bench (ARCHITECTURE §6.5, debug builds only): the tester types the last 4 digits of the
 * card under test (kept in memory), runs tries per light condition and sees only ✓ / ✗ and the
 * time. Nothing is sent, stored or logged; results are copied by hand into docs/OCR_BENCH.md. */
import { useRef, useState } from 'react';
import { Redirect, router } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { BenchView, FakeCamera, type BenchCond, type BenchTry } from '../../screens/card/CardViews';
import { useCardScanner } from '../../state/cardScan';
import { ocrSupported, type CameraLike } from '../../lib/platform/ocr';

export default function CardBench() {
  usePreventScreenCapture();
  const [perm, ask] = useCameraPermissions();
  const cam = useRef<CameraLike | null>(null);
  const [last4, setLast4] = useState('');
  const [cond, setCond] = useState<BenchCond>('indoor');
  const [running, setRunning] = useState(false);
  const [ready, setReady] = useState(false);
  const [tries, setTries] = useState<BenchTry[]>([]);
  const end = (x: BenchTry) => { setTries((xs) => [...xs, x]); setRunning(false); setReady(false); };
  useCardScanner(cam, running && ready, {
    // only the last 4 digits are compared; the number itself is dropped here
    onRead: (pan, ms) => end(pan.slice(-4) === last4 ? { cond, ok: true, ms } : { cond, ok: false, ms, why: 'misread' }),
    onTimeout: () => end({ cond, ok: false, ms: null, why: 'timeout' }),
  });
  if (!__DEV__) return <Redirect href="/settings" />;
  const start = async () => {
    if (!perm?.granted) { const r = await ask(); if (!r.granted) return; }
    setRunning(true);
  };
  return (
    <BenchView last4={last4} onLast4={setLast4} cond={cond} onCond={setCond} running={running}
      onStart={() => void start()} onStop={() => { setRunning(false); setReady(false); }} tries={tries} onReset={() => setTries([])}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/settings'))}
      camera={ocrSupported
        ? <CameraView ref={(r) => { cam.current = r as unknown as CameraLike | null; }} style={{ flex: 1 }} facing="back" animateShutter={false}
            mute onCameraReady={() => setReady(true)} />
        : <FakeCamera />} />
  );
}
