/**
 * B7 screenshots of the accounts gallery at 360 × 800 (scale 1) + a web
 * scroll timing of the 1,000-row list. Needs `npx expo start --web` running.
 *   node scripts/b7-screens.mjs [base=http://localhost:8081] [outDir=../docs/screens/b7]
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

// Playwright is pre-installed globally in the session container (not an app dependency)
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:8081';
const out = process.argv[3] ?? new URL('../../docs/screens/b7/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const SHOTS = [
  ['b7.1-a1-list-dark', 'v=list&scheme=dark'],
  ['b7.1-a1-list-light', 'v=list&scheme=light'],
  ['b7.1-a1-list-dark-200', 'v=list&scheme=dark&scale=2'],
  ['b7.1-a1-hidden', 'v=list&scheme=dark&hidden=1'],
  ['b7.1-a1-loading', 'v=loading&scheme=dark'],
  ['b7.1-a1-empty', 'v=empty&scheme=light'],
  ['b7.1-o15a-picker-dark', 'v=picker&scheme=dark'],
  ['b7.1-o15a-picker-light', 'v=picker&scheme=light'],
  ['b7.1-o15b-consent', 'v=consent&scheme=dark'],
  ['b7.1-o15b-consent-light-200', 'v=consent&scheme=light&scale=2'],
  ['b7.1-o15c-linking', 'v=linking&scheme=dark'],
  ['b7.1-o15c-done', 'v=done&scheme=light'],
  ['b7.1-o15c-failed', 'v=failed-link&scheme=dark'],
  ['b7.1-a2-detail-dark', 'v=detail&scheme=dark'],
  ['b7.1-a2-detail-light', 'v=detail&scheme=light'],
  ['b7.1-a2-detail-200', 'v=detail&scheme=dark&scale=2'],
  ['b7.1-a2-all', 'v=all&scheme=dark'],
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('collapsable')) errors.push(m.text()); }); // FlashList web: dev-only 'collapsable' attribute warning

for (const [name, q] of SHOTS) {
  await page.goto(`${base}/gallery/accounts?${q}&opening=0`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}${name}.png` });
  console.log('shot', name);
}

// filters: search "marche" + "Sorties" chip on the detail list
await page.goto(`${base}/gallery/accounts?v=detail&scheme=dark&opening=0`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.getByPlaceholder(/Rechercher une opération/).fill('marche');
await page.getByText('Sorties', { exact: true }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}b7.1-a2-filtered.png` });
await page.getByText('Période', { exact: true }).click();
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}b7.1-a2-period-sheet.png` });
await page.keyboard.press('Escape');
await page.getByPlaceholder(/Rechercher une opération/).fill('zzz');
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}b7.1-a2-nomatch.png` });
console.log('shot filters');

// 1,000-row scroll on web (Chromium in this container, not the Tecno): frame times while flinging to the end
await page.goto(`${base}/gallery/accounts?v=perf&scheme=dark&opening=0`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
const perf = await page.evaluate(async () => {
  const scroller = [...document.querySelectorAll('div')].find((d) => d.scrollHeight > d.clientHeight + 2000 && getComputedStyle(d).overflowY !== 'visible');
  if (!scroller) return { error: 'no scroller' };
  const frames = [];
  let last = performance.now();
  let running = true;
  const tick = (t) => { frames.push(t - last); last = t; if (running) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const t0 = performance.now();
  for (let i = 0; i < 400; i++) {
    scroller.scrollTop += 120;
    await new Promise((r) => requestAnimationFrame(r));
  }
  running = false;
  const rows = scroller.querySelectorAll('[aria-label]').length;
  const dropped = frames.filter((f) => f > 1000 / 60 * 1.5).length;
  return { ms: Math.round(performance.now() - t0), frames: frames.length, dropped, droppedPct: +(100 * dropped / frames.length).toFixed(1), scrollTop: scroller.scrollTop, height: scroller.scrollHeight, rowsInDom: rows };
});
console.log('perf', JSON.stringify(perf));
await page.screenshot({ path: `${out}b7.1-a2-perf-end.png` });
console.log('errors', errors.length ? errors.slice(0, 10) : 'none');
await browser.close();
