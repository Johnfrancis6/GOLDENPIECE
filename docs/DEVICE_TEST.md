# Phone test — B6 "Done" checks on the Tecno Spark 50

Written by B6.6. Run on the reference phone (SETUP §2); write the results
in `docs/CHAIN_LOG.md` (section "B6 device results") or tell any session.

## Get the APK

1. github.com/Johnfrancis6/GOLDENPIECE → Actions → workflow **android** →
   latest green run on `build/b6-app-shell` (or `main`) → Artifacts →
   `goldenpiece-apk` (zip) → unzip → `goldenpiece-<sha>-arm64.apk`.
2. Copy it to the phone (USB, Drive) and open it. Allow "install unknown
   apps" for the file manager when Android asks. This test APK is signed
   with a debug key: it is for test phones only, never for the store.

## Checks

| # | Check | How | Pass |
|---|---|---|---|
| 1 | Cold start | Swipe the app away from recent apps, wait 10 s, tap the icon with a stopwatch; stop when the Home card amount is shown (M14 skipped by a tap after 0.6 s). Do it 5 times; keep the middle value (p50). | p50 ≤ 3 s |
| 2 | Opening fluidity | Watch M14 once without tapping. | no visible stutter; if it stutters, note it (fallback: drop the dashed guides) |
| 3 | Airplane mode on Home | With a demo open once online: airplane mode on → kill the app → open it. | Home shows cached data + offline banner, no error screen; airplane off → banner leaves within ~30 s |
| 4 | Tour offline | Fresh install, airplane mode on → open → language → country → "Découvrir". | the 6 tour steps play with demo data |
| 5 | Lock | Settings lock delay → leave the app longer than the delay → come back. | O18 asks fingerprint/PIN |
| 6 | 1,000-operation scroll (B7 "Done") | Open the fixture list: with a USB cable, `adb shell am start -d "goldenpiece://gallery/accounts?v=perf"` (or type that link in a note and tap it). Then `adb shell dumpsys gfxinfo com.goldenpiece.app reset`, fling the list from top to bottom and back for 10 s, then `adb shell dumpsys gfxinfo com.goldenpiece.app \| grep -i janky`. Without a computer: Developer options → "Profile HWUI rendering" → "On screen as bars", fling, count bars above the green line. | Janky frames ≤ 5 % (web Chromium reference: 1.8 %) |
| 7 | Link an account | Comptes → "+" → pick an operator → "Autoriser" → wait. Note the seconds from "Autoriser" to "Compte relié". Then airplane mode on → link another → "Autoriser". | linked in ≤ 15 s; the new account shows in Comptes with its operations; offline gives "La connexion a échoué" + "Réessayer", never a blank screen |
| 8 | Data over 2 days (B7 "Done") | Day 0 evening: Settings → Network → Data usage → mobile data → GOLDENPIECE → note the number (or "Reset" the cycle on a new SIM). Days 1 and 2: use the app normally on mobile data only (Wi-Fi off): ~10 opens a day, open Comptes, Dépenses (all 3 pills) and Placements → Marchés each day, pull to refresh twice a day. Day 2 evening: note the number again. Leave the first sync (demo start) out: start the demo on Wi-Fi on day 0. | ≤ 2 MB for the 2 days (web reference B7.6: ≈ 175 KB/day worst case, first sync ≈ 90 KB) |
| 9 | Marchés | Placements → Marchés: scroll to the end, then airplane mode on → leave and come back. | 6 groups, sparklines drawn, no stutter; offline keeps the prices + offline banner |

Also note: Android version, RAM, processor, screen (SETUP §2).
