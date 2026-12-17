# Iron Six training and interface verification

Base revision `dbc1286`. All training and browser observations use synthetic profiles and isolated data. No customer histories were used.

## What the recommendations mean

- Session length sets an upper limit. Beginner sessions start with a smaller set budget and use recent completion, difficulty and pain signals before adding sets. A six-day introductory week can start with six working sets per session. Users under 18 have a separate lower cap. These are product defaults that need individual adjustment.
- Strength estimates use an Epley calculation with effective reps capped at 15 and reported reserve capped at five. No reserve is added for blank effort. Timed holds, unfinished sets, fractional reps and sets over 30 reps do not produce estimated maxima. Treat high-rep estimates and first-session starting weights cautiously.
- A pain flag suppresses the next target and blocks further completion on the affected movement during the session. The coach uses a conservative text screen for urgent symptoms. It can miss unfamiliar phrasing and can also pause for historical or negated symptoms. It cannot diagnose an injury or clear someone to exercise.
- In the active workout, enter one dumbbell's weight or the combined plate weight for a barbell. Voice accepts explicit barbell totals and per-side amounts. Stored barbell resistance includes the bar. The landmine estimate uses a nominal lever contribution. Training volume measures external load times reps. Bodyweight reps and timed holds are tracked separately from external volume.
- Calorie ranges and elapsed duration remain estimates. Logged set times are preferable to the planned session duration. Neither is a physiological measurement.

## Reproducible checks

Run from the repository root after `npm ci --ignore-scripts`.

| Check | Scope |
| --- | --- |
| `npm test` | Unit, integration and simulated account, workout, recovery, mobile and coaching checks |
| `node --test tests/introductory-program.test.js` | Rotations, beginner and youth programming, bodyweight progression and 92,610 next-set combinations |
| `CHROME_BIN=/usr/bin/chromium node scripts/check-mobile-workspaces.cjs` | Requires Playwright and Chromium. Tests phone layouts, safe areas, keyboard entry and selection, feedback, undo, equipment, filters and larger text |
| `node scripts/build-web.mjs` and `node scripts/build-android-web.mjs` | Web and Android web assets, including checksums for 85 illustrations and 68 local images |
| `deno check --config supabase/functions/coach/deno.json supabase/functions/coach/index.ts` | Coach Edge Function. Repeat for auth-bridge |

The dumbbell test combines three training levels, three goals, three difficulty settings, four inventories with 14 starting weights across them, seven rep counts, seven reserve inputs and five feedback states. All 18,522 pain cases suppressed both targets. All numerical recommendations used an available weight. No hard response raised reps at the same load. No increase exceeded 15% and none occurred without reserve data in this matrix. Those checks apply to the tested dumbbell curl scenarios.

In synthetic two-day rotations over eight weeks, 10-minute sessions covered squats, hinges, horizontal and vertical presses, rows and vertical pulls. Sixty-minute beginner weeks grew from 20 to 24 working sets with repeated successful sessions. No variation in either rotation triggered a spurious return-from-layoff adjustment.

## Browser review and release checks

Reviewed the welcome page, onboarding through review, Today before and during logging, Plan, Coach, History, Profiles, equipment and sign-in dialogs. Checked the five main screens at 320, 360, 390, 768 and 1280 CSS pixels. The 320-pixel test initially exposed a history record below the navigation boundary. The corrected record ended 12 pixels above it. Rechecked the circuit timer across a reload while paused and confirmed that skipped work did not create a set.

All 85 guide images decoded in Chromium. The app replaces incorrect printed footers on 25 sheets when rendering them, including in enlarged views. The original image files retain their printed labels. Swapping an illustration requires rechecking the footer location. The image audit covers presentation and labeling. Exercise mechanics still warrant review by a qualified trainer.

Before a production release, verify a physical Android build, voice and camera hardware, real sign-in and cross-device recovery with test accounts, and live coach responses. Run supervised sessions with lifters of different experience levels to compare intended and reported effort. Synthetic outcomes alone cannot establish safe working weights or clinical accuracy.
