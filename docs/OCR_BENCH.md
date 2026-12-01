# OCR bench — bank-card number reading (ARCHITECTURE §6.5)

**Counts and times only — never digits.** The bench screen (`/card/bench`,
debug builds only) asks for the last 4 digits of the card under test (kept
in memory), reads the card with the same pipeline as O13c (expo-camera
still → ML Kit v2 unbundled → parser → 3-of-5 stability) and shows only
✓ (last 4 match) / ✗ (misread or nothing read in 20 s) and the time. It
sends, stores and logs nothing.

## 1. Parser on synthetic OCR output (Jest, `app/__tests__/cardscan.test.ts`)

| Date | Material | Result |
|---|---|---|
| 2026-12-01 (B8.9) | 56 noisy card faces (8 test PANs × 7 noise kinds: clean, O/0 + l/1, S/5 + B/8 + Z/2, dots, double spaces, groups split over two lines, contiguous) + 6 Amex 4-6-5 + 4 others (expired, 19-digit, 13-digit, phone line above) = **66 positives**; **15 negatives** (one digit wrong, swapped digits, 3 groups, expiry / CVV, phone, IBAN-like, date, look-alike words, empty, 12-digit, wrong brand lengths, random serial) | **81 / 81** expected output; no false Luhn-valid PAN |

## 2. Device — test numbers (printed mock-ups)

Target: read ≤ 5 s in good light on the Tecno Spark 50.

| Date | Phone | Card | Paper / font | Light | Tries | ✓ | Median s |
|---|---|---|---|---|---|---|---|
| — | Tecno Spark 50 | 4111 1111 1111 1111 | matte, flat | indoor | | | |
| — | | 5555 5555 5555 4444 | glossy, flat | indoor | | | |
| — | | 3782 822463 10005 | matte, embossed look | indoor | | | |

**Blocked (B8.9):** needs the debug APK on the phone (B8.10 build) and Franco.

## 3. Device — real cards (Franco's own, counts only)

Target: ≥ 80 % in indoor light [assumed].

| Date | Phone | Light | Tries | ✓ | Median s |
|---|---|---|---|---|---|
| — | Tecno Spark 50 | Jour (daylight) | | | |
| — | | Intérieur (indoor) | | | |
| — | | Faible (low) | | | |

**Blocked (B8.9):** same as §2.

## 4. Privacy

No PAN and no image leave the device: the full number lives in one JS
variable (`app/src/state/card.ts`), cleared on confirm or leave; only
`bin6`, `last4`, `brand`, `source` go to `api.save_card`; Sentry
`beforeSend` replaces any 13-19 digit run with `[card]`. Proxy capture
during a scan: **to do with the device test** (B10).
