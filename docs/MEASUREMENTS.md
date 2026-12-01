# Measurements

Budgets from TECH_ANALYSIS §6 and BUILD_PLAN "Done" criteria. Each row says
where and when it was measured. B10 completes this file on the Tecno.

## APK size (BUILD_PLAN B8: one APK per ABI ≤ 30 MB)

Release APK, `android` workflow (expo prebuild + Gradle `assembleRelease`, one
job per ABI, Hermes, JS bundled, template debug signing — test phones only).
The job fails above 30 MB and prints the largest entries.

| Date | Commit | ABI | Size | Budget |
|---|---|---|---|---|
| 2026-12-01 | 5936c58 (native libs stored uncompressed) | arm64-v8a | 51 381 196 B (49.0 MB) | ✗ |
| 2026-12-01 | 5936c58 | armeabi-v7a | 39 731 204 B (37.9 MB) | ✗ |
| 2026-12-01 | 584721a (`useLegacyPackaging`: native libs compressed) | arm64-v8a | **27 573 076 B (26.3 MB)** | ✔ |
| 2026-12-01 | 584721a | armeabi-v7a | **25 441 660 B (24.3 MB)** | ✔ |

Largest entries in the arm64 APK (compressed): JS bundle 5.9 MB, `classes.dex`
4.4 MB, `libreactnative` 2.4 MB, `libcrypto` (SQLCipher) 2.3 MB,
`libbarhopper_v3` + `mlkit_barcode_models` ≈ 3.0 MB (ML Kit barcode, pulled in
by expo-camera although the app never scans barcodes), `resources.arsc` 1.6 MB,
`libhermesvm` 1.1 MB.

Headroom left for B10 if needed: drop the ML Kit barcode library (≈ 3 MB),
R8 minify + resource shrinking (not enabled: needs a device run to check
reflection-based modules), JS bundle review.

## Push latency (B8.6)

Event → Expo answered, 50 events on dev: p95 1.8-2.8 s (≤ 5 s ✔). See
CHAIN_LOG B8.6.
