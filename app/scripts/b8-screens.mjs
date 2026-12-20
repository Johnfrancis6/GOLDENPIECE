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
const scrollTo = (y) => async () => { await page.mouse.move(180, 420); await page.mouse.wheel(0, y); };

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

if (want('b8.2')) {
  const S = [
    ['b8.2-p6-dark', 'asset', 'v=asset&scheme=dark'],
    ['b8.2-p6-light', 'asset', 'v=asset&scheme=light'],
    ['b8.2-p6-en', 'asset', 'v=asset&scheme=dark&lang=en'],
    ['b8.2-p6-3m-candles-scrub-light', 'asset', 'v=asset&scheme=light&range=3M&mode=candles&scrub=40'],
    ['b8.2-p6-5y-candles-dark', 'asset', 'v=asset&scheme=dark&range=5Y&mode=candles'],
    ['b8.2-p6-1y-weekly-candles-dark', 'asset', 'v=asset&scheme=dark&range=1Y&mode=candles'],
    ['b8.2-p6-line-scrub-dark', 'asset', 'v=asset&scheme=dark&range=3M&scrub=20'],
    ['b8.2-p6-monthly-light', 'asset', 'v=monthly&scheme=light&range=5Y'],
    ['b8.2-p6-loading', 'asset', 'v=loading&scheme=dark'],
    ['b8.2-p6-failed', 'asset', 'v=failed&scheme=light'],
    ['b8.2-p6-offline', 'asset', 'v=asset&scheme=light&offline=1'],
    ['b8.2-p6-table', 'asset', 'v=asset&scheme=dark&range=5Y&mode=candles&table=1'],
    ['b8.2-p3-new-dark', 'trade', 'v=new&scheme=dark'],
    ['b8.2-p3-buy-dark', 'trade', 'v=buy&scheme=dark'],
    ['b8.2-p3-buy-light-200', 'trade', 'v=buy&scheme=light&scale=2'],
    ['b8.2-p3-en', 'trade', 'v=buy&scheme=light&lang=en'],
    ['b8.2-p3-search-dark', 'trade', 'v=search&scheme=dark'],
    ['b8.2-p3-date-light', 'trade', 'v=date&scheme=light'],
    ['b8.2-p3-rejected-dark', 'trade', 'v=rejected&scheme=dark'],
    ['b8.2-p1-pending-dark', 'portfolio', 'v=portfolio&scheme=dark&trade=pending'],
    ['b8.2-p1-rejected-light', 'portfolio', 'v=portfolio&scheme=light&trade=rejected'],
  ];
  for (const [n, r, q] of S) await shot(r, n, q);
  await shot('asset', 'b8.2-p6-lower-dark', 'v=asset&scheme=dark', scrollTo(700));
  await shot('asset', 'b8.2-p6-lower-hidden-light', 'v=hidden&scheme=light', scrollTo(700));
  await shot('asset', 'b8.2-p6-nopos-dark', 'v=nopos&scheme=dark', scrollTo(700));
  await shot('asset', 'b8.2-p6-dark-200', 'v=asset&scheme=dark&scale=2');
  await shot('asset', 'b8.2-p6-dark-200-lower', 'v=asset&scheme=dark&scale=2', scrollTo(1500));
  await shot('trade', 'b8.2-p3-sell-held-light', 'v=sell&scheme=light', async () => { await page.getByText('Enregistrer', { exact: true }).click(); });
  await shot('portfolio', 'b8.2-p1-pending-rows-dark', 'v=portfolio&scheme=dark&trade=pending', scrollTo(760));
}

if (want('b8.3')) {
  const S = [
    ['b8.3-p4-new-dark', 'realestate', 'v=new&scheme=dark'],
    ['b8.3-p4-filled-light', 'realestate', 'v=filled&scheme=light'],
    ['b8.3-p4-en', 'realestate', 'v=filled&scheme=dark&lang=en'],
    ['b8.3-p4-new-200', 'realestate', 'v=filled&scheme=dark&scale=2'],
    ['b8.3-p4-errors-light', 'realestate', 'v=errors&scheme=light'],
    ['b8.3-p4-edit-dark', 'realestate', 'v=edit&scheme=dark'],
    ['b8.3-p4-edit-stale-light', 'realestate', 'v=stale&scheme=light'],
    ['b8.3-p4-rejected-dark', 'realestate', 'v=rejected&scheme=dark'],
    ['b8.3-p4-country-dark', 'realestate', 'v=country&scheme=dark'],
    ['b8.3-p4-date-light', 'realestate', 'v=date&scheme=light'],
    ['b8.3-p5-new-dark', 'debt', 'v=new&scheme=dark'],
    ['b8.3-p5-edit-light', 'debt', 'v=edit&scheme=light'],
    ['b8.3-p5-edit-dark', 'debt', 'v=edit&scheme=dark'],
    ['b8.3-p5-en', 'debt', 'v=edit&scheme=light&lang=en'],
    ['b8.3-p5-200', 'debt', 'v=edit&scheme=dark&scale=2'],
    ['b8.3-p5-errors-dark', 'debt', 'v=errors&scheme=dark'],
    ['b8.3-p5-end-date-light', 'debt', 'v=end&scheme=light'],
    ['b8.3-p5-conflict-dark', 'debt', 'v=rejected&scheme=dark'],
  ];
  for (const [n, r, q] of S) await shot(r, n, q);
  await shot('realestate', 'b8.3-p4-new-200-lower', 'v=filled&scheme=dark&scale=2', scrollTo(900));
  await shot('portfolio', 'b8.3-s4-add-sheet-dark', 'v=portfolio&scheme=dark', async () => { await page.getByRole('button', { name: 'Ajouter', exact: true }).click(); });
  await shot('portfolio', 'b8.3-p1-pending-holdings-light', 'v=portfolio&scheme=light&trade=pendingHoldings', scrollTo(1100));
}

if (want('b8.4')) {
  const S = [
    // P8 Risque
    ['b8.4-p8-dark', 's=risk&scheme=dark'],
    ['b8.4-p8-light', 's=risk&scheme=light'],
    ['b8.4-p8-en', 's=risk&scheme=dark&lang=en'],
    ['b8.4-p8-200', 's=risk&scheme=dark&scale=2'],
    ['b8.4-p8-hidden', 's=risk&v=hidden&scheme=dark'],
    ['b8.4-p8-insufficient', 's=risk&v=insufficient&scheme=light'],
    ['b8.4-p8-many-breaches', 's=risk&v=many&scheme=dark'],
    ['b8.4-p8-loading', 's=risk&v=loading&scheme=dark'],
    ['b8.4-p8-failed', 's=risk&v=failed&scheme=light'],
    ['b8.4-p8-empty', 's=risk&v=empty&scheme=dark'],
    ['b8.4-p8-realestate-only', 's=risk&v=realestate&scheme=light'],
    ['b8.4-p8-offline', 's=risk&scheme=dark&offline=1'],
    ['b8.4-b12-vol-scale', 's=risk&scheme=dark&help=vol_ann'],
    ['b8.4-b12-mdd-scale-light', 's=risk&scheme=light&help=max_drawdown'],
    ['b8.4-b12-var-insufficient', 's=risk&v=insufficient&scheme=dark&help=var95_1m'],
    ['b8.4-b12-method', 's=risk&scheme=dark&help=vol_ann&method=1'],
    ['b8.4-p8-var-sheet', 's=risk&scheme=dark&var=1'],
    ['b8.4-p8-threshold-sheet', 's=risk&scheme=dark&threshold=20'],
    ['b8.4-p8-threshold-light', 's=risk&scheme=light&threshold=3'],
    ['b8.4-g1-drawdown-table', 's=risk&scheme=dark&table=1'],
    // P9 Performance
    ['b8.4-p9-dark', 's=performance&scheme=dark'],
    ['b8.4-p9-light', 's=performance&scheme=light'],
    ['b8.4-p9-en', 's=performance&scheme=dark&lang=en'],
    ['b8.4-p9-200', 's=performance&scheme=dark&scale=2'],
    ['b8.4-p9-loss-light', 's=performance&v=loss&scheme=light'],
    ['b8.4-p9-class', 's=performance&scheme=dark&level=class'],
    ['b8.4-p9-period-menu', 's=performance&scheme=dark&menu=1'],
    ['b8.4-p9-period-menu-light', 's=performance&scheme=light&menu=1'],
    ['b8.4-p9-custom-sheet', 's=performance&scheme=dark&sheet=1'],
    ['b8.4-p9-custom', 's=performance&v=custom&scheme=dark'],
    ['b8.4-p9-custom-loading', 's=performance&v=customLoading&scheme=dark'],
    ['b8.4-p9-rate-limited', 's=performance&v=rate&scheme=light'],
    ['b8.4-p9-insufficient', 's=performance&v=insufficient&scheme=dark'],
    ['b8.4-p9-irr-na', 's=performance&v=irrNa&scheme=light'],
    ['b8.4-p9-empty', 's=performance&v=empty&scheme=dark'],
    ['b8.4-p9-loading', 's=performance&v=loading&scheme=dark'],
    ['b8.4-p9-table', 's=performance&scheme=dark&table=1'],
    ['b8.4-b12-twr', 's=performance&scheme=dark&help=twr'],
    ['b8.4-b12-contribution-light', 's=performance&scheme=light&help=contribution'],
  ];
  for (const [n, q] of S) await shot('risk', n, q);
  await shot('risk', 'b8.4-p8-lower-dark', 's=risk&scheme=dark', scrollTo(700));
  await shot('risk', 'b8.4-p8-bottom-light', 's=risk&scheme=light', scrollTo(1600));
  await shot('risk', 'b8.4-p8-200-lower', 's=risk&scheme=dark&scale=2', scrollTo(1400));
  await shot('risk', 'b8.4-p8-exposure-class', 's=risk&scheme=dark&axis=class', scrollTo(1100));
  await shot('risk', 'b8.4-g1-drawdown-scrub', 's=risk&scheme=light&scrub=110', scrollTo(400));
  await shot('risk', 'b8.4-p9-lower-dark', 's=performance&scheme=dark', scrollTo(600));
  await shot('risk', 'b8.4-p9-200-lower', 's=performance&scheme=dark&scale=2', scrollTo(1200));
  await shot('risk', 'b8.4-p8-banner-scroll', 's=risk&scheme=dark', async () => { await page.getByText('Voir', { exact: true }).click(); });
}

if (want('b8.5')) {
  const S = [
    ['b8.5-l1-dark', 's=list&scheme=dark'],
    ['b8.5-l1-light', 's=list&scheme=light'],
    ['b8.5-l1-en', 's=list&scheme=dark&lang=en'],
    ['b8.5-l1-200', 's=list&scheme=dark&scale=2'],
    ['b8.5-l1-hidden', 's=list&v=hidden&scheme=dark'],
    ['b8.5-l1-pending-offline', 's=list&v=offline&scheme=light'],
    ['b8.5-l1-pending', 's=list&v=pending&scheme=dark'],
    ['b8.5-l1-learning', 's=list&v=learning&scheme=dark'],
    ['b8.5-l1-empty-dark', 's=list&v=empty&scheme=dark'],
    ['b8.5-l1-empty-light', 's=list&v=empty&scheme=light'],
    ['b8.5-l1-loading', 's=list&v=loading&scheme=dark'],
    ['b8.5-l1-failed', 's=list&v=failed&scheme=light'],
    ['b8.5-history-dark', 's=history&scheme=dark'],
    ['b8.5-history-light', 's=history&scheme=light'],
    ['b8.5-history-200', 's=history&scheme=dark&scale=2'],
    ['b8.5-history-empty', 's=history&v=empty&scheme=dark'],
    ['b8.5-b13-dark', 's=b13&scheme=dark'],
    ['b8.5-b13-light', 's=b13&scheme=light'],
    ['b8.5-b13-en', 's=b13&scheme=dark&lang=en'],
    ['b8.5-b13-200', 's=b13&scheme=dark&scale=2'],
    ['b8.5-b13-hidden-pin', 's=b13&v=hidden&gate=pin&scheme=light'],
    ['b8.5-b13-answered-elsewhere', 's=b13&v=answered&scheme=dark'],
    ['b8.5-b13-readonly', 's=b13&v=readonly&scheme=light'],
    ['b8.5-b13-offline', 's=b13&v=offline&scheme=dark'],
    ['b8.5-b14-dark', 's=b14&scheme=dark'],
    ['b8.5-b14-light', 's=b14&scheme=light'],
    ['b8.5-b14-en', 's=b14&scheme=dark&lang=en'],
    ['b8.5-b14-200', 's=b14&scheme=dark&scale=2'],
    ['b8.5-b14-phone', 's=b14&v=phone&scheme=dark'],
    ['b8.5-b14-legit', 's=b14&v=legit&scheme=light'],
    ['b8.5-b14-fraud', 's=b14&v=fraud&scheme=dark'],
    ['b8.5-b14-offline', 's=b14&v=offline&scheme=light'],
    ['b8.5-b15-b13-dark', 's=b13&scheme=dark&why=1'],
    ['b8.5-b15-b14-light', 's=b14&scheme=light&why=1'],
    ['b8.5-b15-en', 's=b14&scheme=dark&lang=en&why=1'],
    ['b8.5-b15-200', 's=b14&scheme=dark&scale=2&why=1'],
    ['b8.5-b15-normal', 's=b13&v=normal&scheme=dark&why=1'],
  ];
  for (const [n, q] of S) await shot('alerts', n, q);
  await shot('alerts', 'b8.5-l1-lower', 's=list&scheme=dark', scrollTo(700));
  await shot('alerts', 'b8.5-b13-200-lower', 's=b13&scheme=dark&scale=2', scrollTo(900));
  await shot('alerts', 'b8.5-b14-200-lower', 's=b14&scheme=dark&scale=2', scrollTo(900));
  await shot('alerts', 'b8.5-b15-method', 's=b14&scheme=dark&why=1', async () => { await page.getByText('Comment fonctionne le score ?').click(); });
}

if (want('b8.6')) {
  // design N §5: B13 opened from the notification's Oui / Non (answer pre-selected, the other dimmed)
  const S = [
    ['b8.6-b13-pre-yes-dark', 's=b13&pre=me&scheme=dark'],
    ['b8.6-b13-pre-yes-light', 's=b13&pre=me&scheme=light'],
    ['b8.6-b13-pre-no-dark', 's=b13&pre=not_me&scheme=dark'],
    ['b8.6-b13-pre-no-en', 's=b13&pre=not_me&scheme=light&lang=en'],
    ['b8.6-b13-pre-no-200', 's=b13&pre=not_me&scheme=dark&scale=2'],
  ];
  for (const [n, q] of S) await shot('alerts', n, q);
}

if (want('b8.7')) {
  const S = [
    ['b8.7-s7-dark', 'settings', 's=settings&scheme=dark'],
    ['b8.7-s7-light', 'settings', 's=settings&scheme=light'],
    ['b8.7-s7-en', 'settings', 's=settings&scheme=dark&lang=en'],
    ['b8.7-s7-200', 'settings', 's=settings&scheme=dark&scale=2'],
    ['b8.7-s7-demo-light', 'settings', 's=settings&v=demo&scheme=light'],
    ['b8.7-s7-theme-sheet', 'settings', 's=settings&scheme=dark&open=theme'],
    ['b8.7-s7-unlock-sheet-light', 'settings', 's=settings&v=weak&scheme=light&open=unlock'],
    ['b8.7-s7-amounts-sheet', 'settings', 's=settings&scheme=dark&open=amounts'],
    ['b8.7-s7-threshold-sheet', 'settings', 's=settings&scheme=light&open=threshold'],
    ['b8.7-s7-consents-sheet', 'settings', 's=settings&scheme=dark&open=consents'],
    ['b8.7-s7-signout-all-dialog', 'settings', 's=settings&scheme=dark&open=signOutAll'],
    ['b8.7-s7-demo-reset-dialog', 'settings', 's=settings&v=demo&scheme=light&open=demoReset'],
    ['b8.7-b23-dark', 'settings', 's=devices&scheme=dark'],
    ['b8.7-b23-light', 'settings', 's=devices&scheme=light'],
    ['b8.7-b23-en-200', 'settings', 's=devices&scheme=dark&lang=en&scale=2'],
    ['b8.7-b23-alone', 'settings', 's=devices&v=alone&scheme=light'],
    ['b8.7-b23-sheet', 'settings', 's=devices&scheme=dark&open=d2'],
    ['b8.7-b23-sheet-self-light', 'settings', 's=devices&scheme=light&open=d1'],
    ['b8.7-b23-failed', 'settings', 's=devices&v=failed&scheme=dark'],
  ];
  for (const [n, r, q] of S) await shot(r, n, q);
  await shot('settings', 'b8.7-s7-lower-dark', 's=settings&scheme=dark', scrollTo(700));
  await shot('settings', 'b8.7-s7-bottom-light', 's=settings&scheme=light', scrollTo(2000));
  await shot('settings', 'b8.7-s7-muted-light', 's=settings&v=muted&scheme=light', scrollTo(600));
  await shot('settings', 'b8.7-s7-demo-bottom-dark', 's=settings&v=demo&scheme=dark', scrollTo(2000));
  await shot('settings', 'b8.7-s7-200-lower', 's=settings&scheme=dark&scale=2', scrollTo(1200));
}

if (want('b8.8')) {
  await shot('settings', 'b8.8-s7-export-dialog', 's=settings&scheme=dark&open=export');
  await shot('settings', 'b8.8-s7-delete-dialog-light', 's=settings&scheme=light&open=delete');
  await shot('settings', 'b8.8-s7-delete-typed', 's=settings&scheme=dark&open=delete',
    async () => { await page.getByTestId('dialog-typed').fill('supprimer'); });
  await shot('settings', 'b8.8-s7-delete-en-200', 's=settings&scheme=dark&lang=en&scale=2&open=delete');
}

if (want('b8.9')) {
  const S = [
    ['b8.9-o13a-dark', 'v=intro&scheme=dark'],
    ['b8.9-o13b-light', 'v=camera&scheme=light'],
    ['b8.9-o13c-scan', 'v=scan&scheme=dark'],
    ['b8.9-o13c-timeout-en', 'v=timeout&scheme=dark&lang=en'],
    ['b8.9-o13c-found', 'v=found&scheme=dark'],
    ['b8.9-o13c-found-200', 'v=found&scheme=dark&scale=2'],
    ['b8.9-o13e-denied-light', 'v=denied&scheme=light'],
    ['b8.9-o13f-bank-dark', 'v=bank&scheme=dark'],
    ['b8.9-o13d-done-dark', 'v=done&scheme=dark'],
    ['b8.9-o13d-amex-light-200', 'v=doneAmex&scheme=light&scale=2'],
    ['b8.9-bench-dark', 'v=bench&scheme=dark'],
  ];
  for (const [n, q] of S) await shot('card', n, q);
  await shot('card', 'b8.9-o13e-invalid', 'v=manual&scheme=dark', async () => { await page.getByRole('button', { name: 'Continuer' }).click(); });
}

await browser.close();
if (errors.length) { console.error('page errors:\n' + errors.join('\n')); process.exit(1); }
