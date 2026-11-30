/**
 * B8 screenshots at 360 × 800 (scale 1). Needs `npx expo start --web` running.
 *   node scripts/b8-screens.mjs [base=http://localhost:8081] [outDir=../docs/screens/b8] [only=b8.1]
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] ?? 'http://localhost:8081';
const out = process.argv[3] ?? new URL('../../docs/screens/b8/', import.meta.url).pathname;
const only = process.argv[4];
const want = (part) => !only || only === part;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('collapsable')) errors.push(m.text()); });

async function shot(route, name, q, act) {
  await page.goto(`${base}/gallery/${route}?${q}&opening=0`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1600);
  if (act) { await act(); await page.waitForTimeout(700); }
  await page.screenshot({ path: `${out}${name}.png` });
  console.log('shot', name);
}
const scrollTo = (y) => () => page.mouse.wheel(0, y);

if (want('b8.1')) {
  const S = [
    ['b8.1-p1-dark', 'v=portfolio&scheme=dark'],
    ['b8.1-p1-light', 'v=portfolio&scheme=light'],
    ['b8.1-p1-en', 'v=portfolio&scheme=dark&lang=en'],
    ['b8.1-p1-dark-200', 'v=portfolio&scheme=dark&scale=2'],
    ['b8.1-p1-hidden', 'v=hidden&scheme=dark'],
    ['b8.1-p1-loading', 'v=loading&scheme=dark'],
    ['b8.1-p1-failed', 'v=failed&scheme=light'],
    ['b8.1-p1-empty', 'v=empty&scheme=dark'],
    ['b8.1-p1-offline', 'v=portfolio&scheme=light&offline=1'],
    ['b8.1-p1-nodebt-loss', 'v=nodebt&scheme=dark'],
  ];
  for (const [n, q] of S) await shot('portfolio', n, q);
  await shot('portfolio', 'b8.1-b10-groups-dark', 'v=portfolio&scheme=dark', scrollTo(760));
  await shot('portfolio', 'b8.1-b10-groups-light', 'v=portfolio&scheme=light', scrollTo(760));
  await shot('portfolio', 'b8.1-b10-groups-200', 'v=portfolio&scheme=dark&scale=2', scrollTo(1900));
  await shot('portfolio', 'b8.1-b11-light-200', 'v=portfolio&scheme=light&scale=2', scrollTo(900));
  await shot('portfolio', 'b8.1-g4-selected', 'v=portfolio&scheme=dark', async () => {
    await page.getByRole('button', { name: /^Fonds,/ }).click();
    await page.mouse.wheel(0, 300);
  });
  await shot('portfolio', 'b8.1-g4-currency', 'v=portfolio&scheme=light', async () => {
    await page.getByText('Devise', { exact: true }).click();
    await page.waitForTimeout(400);
    await page.mouse.wheel(0, 300);
  });
  await shot('portfolio', 'b8.1-g4-country', 'v=portfolio&scheme=dark', async () => {
    await page.getByText('Pays', { exact: true }).click();
    await page.waitForTimeout(400);
    await page.mouse.wheel(0, 300);
  });
  await shot('portfolio', 'b8.1-b12-help', 'v=portfolio&scheme=dark', async () => {
    await page.getByRole('button', { name: 'Valeur nette, explication' }).click();
  });
}

await browser.close();
if (errors.length) { console.error('page errors:\n' + errors.join('\n')); process.exit(1); }
