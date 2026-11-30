import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import dev from '../src/lib/env.dev.json';

const headers = readFileSync(resolve(__dirname, '../public/_headers'), 'utf8');
const csp = headers.split('\n').find((l) => l.trim().startsWith('Content-Security-Policy:')) ?? '';

describe('Cloudflare Pages config', () => {
  it('CSP lets the SPA reach its Supabase project (REST + Realtime) and nothing else', () => {
    const host = new URL(dev.supabaseUrl).host;
    const connect = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src')) ?? '';
    expect(connect.split(/\s+/).sort()).toEqual(["'self'", 'connect-src', `https://${host}`, `wss://${host}`].sort());
  });

  it('CSP blocks inline/remote scripts and framing', () => {
    expect(csp).toMatch(/script-src 'self';/);
    expect(csp).toMatch(/frame-ancestors 'none'/);
    expect(csp).toMatch(/object-src 'none'/);
    // TOTP QR comes from Supabase as a data: SVG.
    expect(csp).toMatch(/img-src 'self' data:;/);
  });

  it('SPA fallback serves index.html for client routes', () => {
    const redirects = readFileSync(resolve(__dirname, '../public/_redirects'), 'utf8');
    expect(redirects.trim()).toBe('/* /index.html 200');
  });
});
