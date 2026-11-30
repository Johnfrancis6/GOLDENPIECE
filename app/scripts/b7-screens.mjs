/**
 * B7 screenshots of the accounts gallery at 360 × 800 (scale 1) + a web
 * scroll timing of the 1,000-row list. Needs `npx expo start --web` running.
 *   node scripts/b7-screens.mjs [base=http://localhost:8081] [outDir=../docs/screens/b7] [only=b7.1|b7.3|b7.5|b7.6]
 * (`only=b7.1` = the B7.1 / B7.2 shots + the scroll timing; `only=b7.3` = S5 spending; `only=b7.5` = budgets; `only=b7.6` = markets.)
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

// Playwright is pre-installed globally in the session container (not an app dependency)
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:8081';
const out = process.argv[3] ?? new URL('../../docs/screens/b7/', import.meta.url).pathname;
const only = process.argv[4];
const want = (part) => !only || only === part;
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

if (want('b7.1')) {
for (const [name, q] of SHOTS) {
  await page.goto(`${base}/gallery/accounts?${q}&opening=0`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}${name}.png` });
  console.log('shot', name);
}

// B7.2: operation detail, category change, categories and rules
const SHOTS2 = [
  ['b7.2-a3-dark', 'v=tx&scheme=dark'], ['b7.2-a3-light', 'v=tx&scheme=light'], ['b7.2-a3-dark-200', 'v=tx&scheme=dark&scale=2'],
  ['b7.2-a3-alert', 'v=tx-alert&scheme=dark'], ['b7.2-a3-credit-light', 'v=tx-credit&scheme=light'], ['b7.2-a3-queued', 'v=tx&scheme=dark&queued=1'],
  ['b7.2-a3-missing', 'v=tx-missing&scheme=dark'], ['b7.2-a4-picker', 'v=picker&scheme=dark'], ['b7.2-a4-picker-light', 'v=picker&scheme=light'],
  ['b7.2-a4-apply', 'v=apply&scheme=dark'], ['b7.2-a4-apply-light-200', 'v=apply&scheme=light&scale=2'],
  ['b7.2-d4-list', 'v=list&scheme=dark'], ['b7.2-d4-list-light', 'v=list&scheme=light'], ['b7.2-d4-loading', 'v=list-loading&scheme=dark'],
  ['b7.2-d4-cat-light', 'v=cat&scheme=light'], ['b7.2-d4-cat-dark-200', 'v=cat&scheme=dark&scale=2'], ['b7.2-d4-cat-user', 'v=cat-user&scheme=dark'],
  ['b7.2-d4-cat-norule', 'v=cat-norule&scheme=dark'], ['b7.2-d4-rule-sheet', 'v=rule&scheme=dark'], ['b7.2-d4-delete-dialog', 'v=dialog&scheme=dark'],
];
for (const [name, q] of SHOTS2) {
  await page.goto(`${base}/gallery/categories?${q}&opening=0`, { waitUntil: 'networkidle' });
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

}

// B7.3: S5 spending (Aperçu + Flux) at 360 × 800
const SHOTS3 = [
  ['b7.3-s5-overview-dark', 'v=overview&scheme=dark'], ['b7.3-s5-overview-light', 'v=overview&scheme=light'],
  ['b7.3-s5-overview-dark-200', 'v=overview&scheme=dark&scale=2'], ['b7.3-s5-overview-hidden', 'v=overview&scheme=dark&hidden=1'],
  ['b7.3-s5-overview-en', 'v=overview&scheme=light&lang=en'], ['b7.3-s5-first-month', 'v=first&scheme=dark'],
  ['b7.3-s5-closed-month', 'v=closed&scheme=light'], ['b7.3-s5-offline', 'v=overview&scheme=dark&offline=1'],
  ['b7.3-s5-loading', 'v=loading&scheme=dark'], ['b7.3-s5-empty', 'v=empty&scheme=dark'],
  ['b7.3-s5-flux-dark', 'v=flows&scheme=dark'], ['b7.3-s5-flux-light', 'v=flows&scheme=light'],
  ['b7.3-s5-flux-200', 'v=flows&scheme=dark&scale=2'], ['b7.3-s5-flux-light-200', 'v=flows&scheme=light&scale=2'],
  ['b7.3-s5-flux-over', 'v=over&scheme=dark'], ['b7.3-s5-flux-noincome', 'v=noincome&scheme=light'],
  ['b7.3-s5-flux-hidden', 'v=flows&scheme=dark&hidden=1'],
];
const scrollTo = (y) => page.evaluate((y) => {
  const sc = [...document.querySelectorAll('div')].filter((d) => d.scrollHeight > d.clientHeight + 40 && getComputedStyle(d).overflowY !== 'visible')
    .sort((a, b) => b.clientHeight - a.clientHeight)[0];
  if (sc) sc.scrollTop = y;
}, y);
const go3 = async (q) => { await page.goto(`${base}/gallery/spending?${q}&opening=0`, { waitUntil: 'networkidle' }); await page.waitForTimeout(2600); };
if (want('b7.3')) {
  for (const [name, q] of SHOTS3) {
    await go3(q);
    await page.screenshot({ path: `${out}${name}.png` });
    console.log('shot', name);
  }
  // below the first screen: tiles + "Catégories et règles"
  for (const [name, q, y] of [['b7.3-s5-overview-tiles', 'v=overview&scheme=dark', 640], ['b7.3-s5-overview-tiles-light-200', 'v=overview&scheme=light&scale=2', 1500]]) {
    await go3(q); await scrollTo(y); await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}${name}.png` }); console.log('shot', name);
  }
  // scrub: finger held on "Courses" → hero becomes the category
  await go3('v=overview&scheme=dark');
  const row = page.getByLabel(/^Courses, /).first();
  const box = await row.boundingBox();
  await page.mouse.move(box.x + 150, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}b7.3-s5-scrub.png` }); await page.mouse.up(); console.log('shot scrub');
  // expanded list, table sheet, month sheet, help sheet
  await page.getByText('Voir les 9 catégories').click(); await page.waitForTimeout(600); await scrollTo(200); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}b7.3-s5-expanded.png` }); console.log('shot expanded');
  await page.getByText('Voir en tableau').click(); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}b7.3-s5-table.png` }); console.log('shot table');
  await go3('v=overview&scheme=light');
  await page.getByLabel(/^Mois, novembre/).click(); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}b7.3-s5-month-sheet.png` }); console.log('shot month sheet');
  await go3('v=overview&scheme=dark'); await scrollTo(640); await page.waitForTimeout(300);
  await page.getByLabel("Taux d'épargne, aide").click(); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}b7.3-s5-help-sheet.png` }); console.log('shot help');
  // Flux: tap "Courses" → its path stays
  await go3('v=flows&scheme=dark');
  await page.getByLabel(/^Courses, /).first().click(); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}b7.3-s5-flux-selected.png` }); console.log('shot flux selected');
  await page.getByText('Voir en tableau').click(); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}b7.3-s5-flux-table.png` }); console.log('shot flux table');
}


// B7.5: S5 Budgets (D3, B6 rows) + B18 budget form
if (want('b7.5')) {
  const SHOTS5 = [
    ['b7.5-d3-dark', 'v=budgets&scheme=dark'], ['b7.5-d3-light', 'v=budgets&scheme=light'], ['b7.5-d3-dark-200', 'v=budgets&scheme=dark&scale=2'],
    ['b7.5-d3-light-200', 'v=budgets&scheme=light&scale=2'], ['b7.5-d3-hidden', 'v=budgets&scheme=dark&hidden=1'], ['b7.5-d3-en', 'v=budgets&scheme=light&lang=en'],
    ['b7.5-d3-over', 'v=budgets-over&scheme=dark'], ['b7.5-d3-over-light', 'v=budgets-over&scheme=light'], ['b7.5-d3-empty', 'v=budgets-none&scheme=dark'],
    ['b7.5-d3-loading', 'v=budgets-loading&scheme=dark'], ['b7.5-d3-offline', 'v=budgets&scheme=dark&offline=1'],
  ];
  for (const [name, q] of SHOTS5) { await go3(q); await page.screenshot({ path: `${out}${name}.png` }); console.log('shot', name); }
  const goF = async (q) => { await page.goto(`${base}/gallery/budget?${q}&opening=0`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200); };
  for (const [name, q] of [['b7.5-b18-new-dark', 'v=new&scheme=dark'], ['b7.5-b18-new-light', 'v=new&scheme=light'], ['b7.5-b18-edit-dark', 'v=edit&scheme=dark'],
    ['b7.5-b18-edit-light-200', 'v=edit&scheme=light&scale=2'], ['b7.5-b18-edit-en', 'v=edit&scheme=dark&lang=en']]) {
    await goF(q); await page.screenshot({ path: `${out}${name}.png` }); console.log('shot', name);
  }
  // required missing → category sheet opens; then amount error
  await goF('v=new&scheme=dark');
  await page.getByText('Enregistrer', { exact: true }).click(); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}b7.5-b18-picker.png` }); console.log('shot picker');
  await page.getByText('Transport', { exact: true }).click(); await page.waitForTimeout(500);
  await page.getByText('Enregistrer', { exact: true }).click(); await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}b7.5-b18-error.png` }); console.log('shot error');
  await page.getByLabel(/^Montant par mois/).fill('100000'); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}b7.5-b18-filled.png` }); console.log('shot filled');
  await page.getByLabel('Fermer').click(); await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}b7.5-b18-discard.png` }); console.log('shot discard');
  await goF('v=edit&scheme=light');
  await page.getByText('Supprimer le budget', { exact: true }).click(); await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}b7.5-b18-delete.png` }); console.log('shot delete');
}

// B7.6: S4 frame + P7 Marchés (B9 rows)
if (want('b7.6')) {
  const goM = async (q) => { await page.goto(`${base}/gallery/markets?${q}&opening=0`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500); };
  for (const [name, q, y] of [
    ['b7.6-p7-dark', 'v=markets&scheme=dark'], ['b7.6-p7-light', 'v=markets&scheme=light'],
    ['b7.6-p7-dark-200', 'v=markets&scheme=dark&scale=2'], ['b7.6-p7-light-200', 'v=markets&scheme=light&scale=2'],
    ['b7.6-p7-en', 'v=markets&scheme=light&lang=en'], ['b7.6-p7-loading', 'v=loading&scheme=dark'],
    ['b7.6-p7-failed', 'v=failed&scheme=light'], ['b7.6-p7-offline', 'v=markets&scheme=dark&offline=1'],
    ['b7.6-p7-stale', 'v=stale&scheme=dark', 700], ['b7.6-p7-fx-crypto', 'v=markets&scheme=dark', 1500],
    ['b7.6-p7-sources-light', 'v=markets&scheme=light', 4000], ['b7.6-s4-soon', 'v=soon&scheme=dark'],
  ]) {
    await goM(q);
    if (y) { await scrollTo(y); await page.waitForTimeout(400); }
    await page.screenshot({ path: `${out}${name}.png` }); console.log('shot', name);
  }
  await goM('v=markets&scheme=dark');
  await page.getByLabel('Ajouter', { exact: true }).click(); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}b7.6-s4-add-sheet.png` }); console.log('shot add sheet');
}

if (want('b7.1')) {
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
}
console.log('errors', errors.length ? errors.slice(0, 10) : 'none');
await browser.close();
