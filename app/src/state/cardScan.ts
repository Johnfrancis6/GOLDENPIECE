/** O13c / bench scan loop: still → OCR → parser → 3-of-5 stability (ARCHITECTURE §6.3).
 * Stops at the first stable number or when `active` turns false; `onTimeout` once after 20 s
 * (the loop keeps reading: the user may still get a read while the manual offer shows). */
import { useEffect, useRef, type RefObject } from 'react';
import { StableReader, parseFrame } from '../lib/cardscan';
import { readFrame, type CameraLike } from '../lib/platform/ocr';

export const SCAN_TIMEOUT_MS = 20_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Handlers = { onRead: (pan: string, ms: number) => void; onTimeout: () => void };

export function useCardScanner(cam: RefObject<CameraLike | null>, active: boolean, handlers: Handlers) {
  const h = useRef(handlers);
  useEffect(() => { h.current = handlers; });
  useEffect(() => {
    if (!active) return;
    let stop = false;
    const reader = new StableReader();
    const t0 = Date.now();
    const timer = setTimeout(() => { if (!stop) h.current.onTimeout(); }, SCAN_TIMEOUT_MS);
    void (async () => {
      while (!stop) {
        const c = cam.current;
        if (!c) { await sleep(150); continue; }
        try {
          const pan = reader.push(parseFrame(await readFrame(c)));
          if (stop) return;
          if (pan) { clearTimeout(timer); h.current.onRead(pan, Date.now() - t0); return; }
        } catch { await sleep(300); }
      }
    })();
    return () => { stop = true; clearTimeout(timer); };
  }, [cam, active]);
}
