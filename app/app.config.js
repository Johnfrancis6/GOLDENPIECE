// Dynamic layer over app.json (B8.10). FCM needs `android.googleServicesFile`,
// but google-services.json is never committed: CI writes it from the GitHub
// secret GOOGLE_SERVICES_JSON and points GOOGLE_SERVICES_FILE at it. Without
// the secret the APK builds as before and push registration fails softly.
module.exports = ({ config }) => {
  const file = process.env.GOOGLE_SERVICES_FILE;
  if (!file) return config;
  return { ...config, android: { ...config.android, googleServicesFile: file } };
};
