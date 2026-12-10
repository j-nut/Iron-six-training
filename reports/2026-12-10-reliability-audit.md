# Iron Six reliability audit — 2026-12-10

## Scope
Reviewed the workout planner and difficulty/mode switches, equipment load selection and
recommendations, set entry and resume, history and records, training analytics and energy
estimates, camera/voice logging, timer, exercise swaps, account-scoped journal saving, and
web/Android asset entrypoints. The existing suite also exercises onboarding, auth, backups,
cloud reconciliation, native integration, UI rendering, exercise media, and program schedules.

## Corrections
- A shared load-accounting module separates weight per dumbbell from total barbell load and
  independently handles reps per side. Bilateral dumbbell volume counts two implements;
  one-arm work counts both sides; single-implement goblet/pullover/hip-thrust work is not doubled.
  History, adaptive insights and trainer analytics use the same convention. Raw recorded weights
  remain unchanged. Combined movements with one load field remain inherently ambiguous.
- Hold seconds are excluded from rep volume and estimated strength, while timed circuit intervals
  are not mistaken for holds. Original rep prescriptions survive circuit conversion and swaps.
  Fixed hold targets, manual entries, and accessible field labels are preserved.
- Decimal loads and backoff rounding corrected; cache invalidates when a historical weight changes
  even when the number of entries is unchanged. Related exercise suggestions do not mix different
  implements/side conventions. Generated dumbbell bench references do not seed barbell bench loads.
- Camera and speech cannot apply a stale count/confirmation to a different set or profile,
  or bridge a change of tracked working side. A camera stall clears an incomplete rep.
  Unsupported holds and compound movements do not advertise auto-counting; unilateral work
  requires user confirmation since one camera cannot confirm both sides.
- Resume picks the earliest incomplete set even after undoing earlier work. A running timer cannot
  restart on duplicate start, nor advance beyond the end. Journal refused-write status and retry
  are scoped to the current account; edited values refresh the history view.
- History filters avoid future-dated PRs and invalid timestamps; exports preserve original set
  numbers, and legacy numeric lb strings participate in history comparisons. Weight and reps/seconds
  conventions are visible alongside logging fields without changing existing visual identity.

## Verification
- Unmodified baseline: 724 automated tests passed.
- Added focused regressions covering load/side combinations, timed versus rep accounting, cross-view
  agreement, camera unsupported movements and limb switching, decimal and backoff handling, stale
  history cache, benchmark mismatch, stale voice/profile targeting, resume, and circuit bounds.
- Node suite and both web and Android web asset packaging are run locally. GitHub CI additionally
  runs real Chromium mobile layouts, Edge Function type checks and Android builds.

## Important limitations / follow-up
- Synthetic camera landmarks and mocked browser/DOM interactions are not a substitute for actual
  gym recordings on Android/iOS, occlusions, different angles, alternating arms or camera permissions.
  Those device checks remain necessary, along with installed-app microphone and reload tests.
- Actual account-to-account and offline-to-online synchronization with production credentials
  was not exercised. Do not infer that live cloud or historical ambiguity is fully resolved.
- No migration rewrites old user-entered values. An old combined-total dumbbell entry cannot be
  distinguished from a per-hand entry without explicit user confirmation. Compound supersets
  sharing a single weight field cannot be reliably broken into component loads.
- Full visual checks require the CI browser; the local Chromium executable is not installed.
  Changes are maintained in a separate branch and should be merged only after relevant checks pass.

## Plate-loading follow-up
Barbell workout fields now show total plate weight (split equally across the two sleeves);
recommendation text supplies the per-side plate amount too. Landmine fields show only plates
on the free sleeve, with a nominal half-bar contribution for progression and analytics.
Profile settings allow the actual empty bar mass to be changed from the 45 lb default.
New set records retain the bar contribution so changing the profile later does not alter
the historical plate amount. Existing canonical loads and old workout records are not rewritten.
Landmine geometry varies by angle and bar dimensions; the half-bar estimate is explicitly not
a calibrated force measurement. Both barbell and landmine load rounding are offset by the
empty-bar contribution and the landmine plate increment is half the bilateral barbell jump.
