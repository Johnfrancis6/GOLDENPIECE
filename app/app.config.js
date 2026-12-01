// Dynamic layer over app.json.
// - B8.10: FCM needs `android.googleServicesFile`, but google-services.json is
//   never committed: CI writes it from the GitHub secret GOOGLE_SERVICES_JSON
//   and points GOOGLE_SERVICES_FILE at it. Without the secret the APK builds
//   as before and push registration fails softly.
// - B10.1: the release workflow (apk.yml) sets APP_VERSION_CODE (monotonic,
//   from the run number) and optionally APP_VERSION (from a `v*` tag), so each
//   release can be installed over the previous one.
module.exports = ({ config }) => {
  const android = { ...config.android };
  const file = process.env.GOOGLE_SERVICES_FILE;
  if (file) android.googleServicesFile = file;
  const code = Number.parseInt(process.env.APP_VERSION_CODE ?? '', 10);
  if (Number.isInteger(code) && code > 0) android.versionCode = code;
  const version = process.env.APP_VERSION;
  const out = { ...config, android };
  if (version && /^\d+\.\d+\.\d+$/.test(version)) out.version = version;
  return out;
};
