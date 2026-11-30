#!/usr/bin/env node
/**
 * B9.5 end-to-end run of the bank dashboard against goldenpiece-dev (Playwright, Chromium).
 *
 * BASE_URL = the deployed Pages URL, or (default) `npx vite preview --port 4173`, which serves the
 * same headers as Cloudflare Pages (vite.config.ts reads public/_headers).
 *
 * Part A — anonymous, always runs:
 *   security headers present (CSP, X-Frame-Options, nosniff); SPA fallback (deep links answer index.html);
 *   /legal loads its texts from Supabase under the CSP; guarded routes go to /login; no CSP violation,
 *   no console error.
 * Part B — analyst, runs when credentials exist (ANALYST_EMAIL / ANALYST_PASSWORD / ANALYST_TOTP_SECRET
 *   from the environment, else dashboard/.env.analyst.local written by `npm run dev-analyst`):
 *   login + TOTP → queue → Réglages (lazy chunk) → Ops (lazy chunk) → queue; if an alert is under review,
 *   decide it "Légitime" (L), wait for the 8 s toast to close, and check the row moved to "Décidées aujourd'hui".
 *   E2E_DECIDE=0 skips the decision.
 *
 * Exit code 1 on any failed check. Run: NODE_USE_ENV_PROXY=1 node e2e/dashboard.e2e.mjs
 * (in CI: the `playwright` package from npm; in a session: the global install is used as a fallback).
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DASH = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(`${DASH}/package.json`);
const { TOTP } = req('otpauth');
let pw;
try { pw = req('playwright'); } catch { pw = createRequire(`${execSync('npm root -g').toString().trim()}/`)('playwright'); }
const BASE = (process.env.BASE_URL || 'http://localhost:4173').replace(/\/$/, '');
const local = /localhost|127\.0\.0\.1/.test(BASE);

const fileCred = existsSync(`${DASH}/.env.analyst.local`)
  ? Object.fromEntries(readFileSync(`${DASH}/.env.analyst.local`, 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
  : {};
const cred = {
  email: process.env.ANALYST_EMAIL || fileCred.ANALYST_EMAIL,
  password: process.env.ANALYST_PASSWORD || fileCred.ANALYST_PASSWORD,
  totp: process.env.ANALYST_TOTP_SECRET || fileCred.ANALYST_TOTP_SECRET,
};

const log = (...a) => console.log(new Date().toISOString().slice(11, 23), ...a);
const failures = [];
const check = (ok, what) => { log(ok ? 'PASS' : 'FAIL', what); if (!ok) failures.push(what); };

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const browser = await pw.chromium.launch({ proxy });
const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
// CSP violations are reported to the page as events; collect them.
await ctx.addInitScript(() => {
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
const csp = async () => page.evaluate(() => window.__csp);

// ---- Part A: anonymous -------------------------------------------------------------------------
let t = Date.now();
const resp = await page.goto(`${BASE}/legal`);
const h = resp.headers();
check(resp.status() === 200, `/legal deep link answers 200 (SPA fallback) — ${resp.status()}`);
check(/script-src 'self'/.test(h['content-security-policy'] || ''), 'Content-Security-Policy header');
check(h['x-frame-options'] === 'DENY' && h['x-content-type-options'] === 'nosniff', 'X-Frame-Options + nosniff');
if (!local) check(/max-age=/.test(h['strict-transport-security'] || ''), 'HSTS on the deployed site');
await page.locator('article.legal-doc').first().waitFor({ timeout: 15000 });
log('/legal texts visible', Date.now() - t, 'ms');
check((await page.locator('article.legal-doc').count()) >= 2, '/legal shows Conditions + Confidentialité (Supabase anon RPC under CSP)');

for (const path of ['/settings', '/ops', '/alerts/00000000-0000-0000-0000-000000000000']) {
  await page.goto(`${BASE}${path}`);
  await page.getByLabel('E-mail', { exact: true }).waitFor({ timeout: 10000 });
  check(new URL(page.url()).pathname === '/login', `${path} without a session → /login`);
}
check((await csp()).length === 0, `no CSP violation (anonymous) ${JSON.stringify(await csp())}`);

// ---- Part B: analyst ---------------------------------------------------------------------------
if (!cred.email || !cred.password || !cred.totp) {
  log('SKIP analyst part: no credentials (npm run dev-analyst, or ANALYST_* env)');
} else {
  await page.goto(`${BASE}/`);
  await page.getByLabel('E-mail', { exact: true }).fill(cred.email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(cred.password);
  await page.getByRole('button', { name: /connecter/i }).click();
  const otp = page.locator('input[autocomplete="one-time-code"]');
  await otp.waitFor({ timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector('input[autocomplete="one-time-code"]')?.disabled);
  const left = 30 - (Math.floor(Date.now() / 1000) % 30);
  if (left < 5) await page.waitForTimeout(left * 1000 + 500);
  await otp.focus();
  t = Date.now();
  await page.keyboard.type(new TOTP({ secret: cred.totp, digits: 6, period: 30 }).generate(), { delay: 40 });
  const listbox = page.getByRole('listbox');
  await listbox.waitFor({ timeout: 20000 });
  log('code → queue', Date.now() - t, 'ms');
  check(true, 'login + TOTP → queue');

  t = Date.now();
  await page.getByRole('link', { name: /Réglages/ }).click();
  await page.locator('table.ptable tbody tr').first().waitFor({ timeout: 15000 });
  check(true, `Réglages (lazy chunk) ${Date.now() - t} ms`);
  t = Date.now();
  await page.getByRole('link', { name: /Ops/ }).click();
  await page.locator('main, .page').first().waitFor();
  await page.waitForTimeout(1500);
  check(!(await page.getByText(/erreur|error/i).count()), `Ops (lazy chunk) ${Date.now() - t} ms`);
  await page.getByRole('link', { name: /Alertes/ }).click();
  await listbox.waitFor();

  const pending = page.locator('[role="group"]').filter({ has: page.getByText(/^En analyse · \d+/) }).locator('[role="option"]');
  const n = await pending.count();
  if (process.env.E2E_DECIDE === '0') log('SKIP decision (E2E_DECIDE=0)');
  else if (!n) log('SKIP decision: no alert under review on dev right now');
  else {
    const id = await pending.first().getAttribute('data-id');
    await pending.first().click();
    await page.waitForFunction(() => !document.querySelector('.btn-decide')?.hasAttribute('disabled'), null, { timeout: 15000 });
    await page.locator('body').click({ position: { x: 5, y: 790 } }).catch(() => {});
    await page.keyboard.press('l');
    await page.getByText('Décision enregistrée').waitFor({ timeout: 5000 });
    await page.getByText('Décision enregistrée').waitFor({ state: 'hidden', timeout: 12000 });
    await page.waitForTimeout(1500);
    const today = page.locator('[role="group"]').filter({ has: page.getByText(/^Décidées aujourd/) });
    check((await today.locator(`[data-id="${id}"]`).count()) === 1, `alert ${id.slice(0, 8)} decided Légitime → "Décidées aujourd'hui"`);
  }
  check((await csp()).length === 0, `no CSP violation (analyst) ${JSON.stringify(await csp())}`);
}

check(errors.length === 0, `no console error ${errors.length ? JSON.stringify(errors.slice(0, 5)) : ''}`);
await browser.close();
log(failures.length ? `${failures.length} check(s) failed` : 'all checks passed');
process.exit(failures.length ? 1 : 0);
