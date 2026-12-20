// B10.1: release version code / name and FCM file come from the environment.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const dynamic = require('../app.config.js') as (a: { config: Record<string, unknown> }) => {
  version?: string;
  android: { versionCode?: number; googleServicesFile?: string; package?: string };
};

const base = { version: '0.1.0', android: { package: 'com.goldenpiece.app' } };
const keys = ['APP_VERSION_CODE', 'APP_VERSION', 'GOOGLE_SERVICES_FILE'] as const;

describe('app.config.js', () => {
  const saved = keys.map((k) => process.env[k]);
  afterEach(() => keys.forEach((k, i) => (saved[i] === undefined ? delete process.env[k] : (process.env[k] = saved[i]))));

  it('keeps app.json as is without env', () => {
    keys.forEach((k) => delete process.env[k]);
    const out = dynamic({ config: base });
    expect(out.version).toBe('0.1.0');
    expect(out.android).toEqual({ package: 'com.goldenpiece.app' });
  });

  it('sets versionCode, version and FCM file from env', () => {
    process.env.APP_VERSION_CODE = '1042';
    process.env.APP_VERSION = '1.0.0';
    process.env.GOOGLE_SERVICES_FILE = './google-services.json';
    const out = dynamic({ config: base });
    expect(out.version).toBe('1.0.0');
    expect(out.android).toEqual({ package: 'com.goldenpiece.app', versionCode: 1042, googleServicesFile: './google-services.json' });
  });

  it('ignores malformed values', () => {
    process.env.APP_VERSION_CODE = 'abc';
    process.env.APP_VERSION = '1.0.0-rc1';
    const out = dynamic({ config: base });
    expect(out.version).toBe('0.1.0');
    expect(out.android.versionCode).toBeUndefined();
  });
});
