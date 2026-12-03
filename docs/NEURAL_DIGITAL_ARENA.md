# ByteRival Neural Digital Arena

## Local review

The review servers run against fictional SQLite databases. Open [Join a Quiz](http://localhost:5391/join), [Guest Workspace](http://localhost:5391/guest), or [Student Sign In](http://localhost:5391/student). The existing ranking preview also serves the new [join page](http://localhost:5387/join) with its own local data.

On the same Wi‑Fi, use the Network address Vite prints. The verified preview address on this network was [192.168.32.84:5391](http://192.168.32.84:5391/join). The API binds to loopback. The preview has two approved fictional guest quizzes and uses `data/byterival-guest-preview.sqlite`.

```sh
cd /Users/hovo/Desktop/ByteRival
npm ci
npm run preview:guest
```

1. Open [the local lecturer page](http://localhost:5391/) and use the development lecturer listed in the [project README](../README.md). Start a fictional live quiz to display the PIN and QR link. Open the join page in another browser profile, enter the PIN, enter a nickname, select a character and choose **Enter Arena**.
2. For a guest live game, host an unranked practice room and enable **Allow guests with the PIN or QR link**. Then scan its QR or choose **Join Friends** in Guest Workspace and enter the PIN. Use **Play Solo** in Guest Workspace to try an approved demo quiz.
3. Use the **Appearance** selector for Light, Dark or System. **Pause animation** freezes the decorative arena, and **Resume animation** restarts it. The Guest Workspace has the corresponding **Pause Aurora** and **Play Aurora** controls. The browser's reduced-motion setting supplies a still scene automatically.

## Implementation

- `client/arena-entry.tsx` owns the single Join a Quiz form for ordinary links, guest links and QR entry. The existing student login preserves a valid six-digit PIN in its local return path. Anonymous admission continues to use the existing guest session and room authorization.
- `client/segmented-pin-input.tsx` renders six digit cells around one labeled text input. It supports a mobile numeric keyboard, insertion, deletion, left/right navigation, Home, End and pasting a full PIN. Leading zeroes stay in the string. Client-side formatting gives feedback; room availability comes from the server response.
- `client/neural-arena.css`, `client/neural-background.tsx` and `client/neural-decoration.*` define the desktop and mobile scenes. They use ASCII bytes derived from `ByteRival`, original SVG neural traces, a perspective grid, opposing lavender and mint fields, a focused central card and the existing ByteRival character images. The same accessible native dialog is a desktop picker and mobile bottom sheet.
- `client/ambient-motion.tsx` manages the decorative motion preference, page visibility and intersection. `client/aurora-wave-canvas.tsx` paints both the arena waves and the Guest Workspace waves. It limits render resolution to 1.35 million pixels, uses at most 12 paths and 15 particles on desktop and six of each on mobile, and reuses cached glow sprites within each loop. Canvas updates avoid React renders per frame. Visibility, motion preferences, pause and unmount all stop the continuous loop.
- `client/game.tsx` and `client/arena.css` display a short, non-interactive entry effect after successful HTTP admission. Socket.IO connects immediately, and the lobby renders as its real state arrives. Reduced motion suppresses the entry effect.
- `client/guest-aurora.tsx`, `client/guest.tsx`, `client/guest.css`, `client/guest-entry.tsx`, `client/student.tsx` and `client/admin.tsx` share the Aurora accents and show the existing Student, Guest and Lecturer access paths as spaced actions. All new interface strings are localized in `client/armenian.ts`.

The canonical logo and asset mappings are reused. The new decorative artwork is original repository code and introduces no external artwork or asset license. The join surface is a lazy frontend route. Application server code, gameplay, scores, ranking modes, migrations and data schemas are unchanged.

## Verification

The baseline was `fa519445699c2b18e6cbccb7bedbfbc9c067bd70`. Before implementation, 38 SQLite automated tests, five Chrome workflows, lint, production build and the 50-student local load regression passed.

After implementation, all 38 automated tests and all six browser workflows passed on both SQLite and disposable loopback PostgreSQL. Type checking, lint and the production build passed.

The current browser checks cover 320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440 and 1920 px in Armenian and English. The test suite covers numeric input, clipboard input, keyboard and focus behavior, recoverable network failures, duplicate-submit protection, guest and verified student joins, animations, resize, short viewports, native dialog behavior, restored participants, ongoing Socket.IO gameplay and the existing official scoring modes. Document hiding is simulated in the visibility test; offscreen motion is verified by scrolling.

Chrome desktop and mobile viewport emulation were used. The mobile smoke checks include touch input, short viewport, simulated rotation and numeric keyboard attributes. Physical-device keyboards, Safari and Android Chrome on hardware still require owner review.

Actual browser screenshots and the motion recording are in the ignored local folder `data/neural-preview`. The failed PIN, connecting state, lobby and arrival screenshots came from a fictional room in the browser suite. Desktop and mobile appearance screenshots came from the running preview.

### Baseline and current measurements

| Local observation | Before | After |
|---|---:|---:|
| Development join-route resource entries | 91 | 55 |
| Chrome main-thread work during 3 idle seconds, 390 px | 6 ms | 146 ms |
| Chrome main-thread work during 3 idle seconds, 1440 px | 7 ms | 211 ms |
| Chrome sampled JS heap, 390 px | 11.2 MiB | 11.9 MiB |
| Chrome sampled JS heap, 1440 px | 11.2 MiB | 10.6 MiB |
| 50 students, join to lobby p95 | 114 ms | 142 ms |
| 50 students, answer acknowledgment p95 | 20 ms | 21 ms |
| 50 students, reconnect p95 | 85 ms | 84 ms |
| 50 students, server peak RSS | 180 MiB | 203 MiB |

Browser values are single-run local Chrome samples with decorations enabled. The new drawing work is visible in the main-thread measurement. Pause, reduced-motion and offscreen tests confirmed the decorative drawing stopped. In both load runs 500 answers persisted, official scores matched the server rules, 10 intentional reconnections completed and there were zero unexpected disconnects or failed requests. Server measurements include a synthetic 10-question quiz with media and integrity events; they are sensitive to concurrent local work. Render Free and the Neon network were outside this test.

The built join route adds a 4.01 kB gzip entry module and a 4.94 kB gzip stylesheet. The shared motion and network module is 2.37 kB gzip. The gameplay JavaScript chunk decreased from 11.81 kB to 10.94 kB gzip. Browser development requests include Vite modules and are not deployment transfer sizes.

## Checkpoints and release

The branch for review is `feature/byterival-neural-digital-arena`. The verified backup branch `backup/pre-neural-digital-arena` and tag `pre-neural-digital-arena-stable` both point at the exact baseline above. For a clean local rollback use:

```sh
git switch --detach pre-neural-digital-arena-stable
```

The owner approval gate is before every production action. If approved, follow the [production backup and separate restore procedure](PRODUCTION_RELEASE.md) using the actual Render predecessor and a maintenance window. Compare its migration history with the release first. This Arena update introduces no migration; deployment from an older baseline may still include pending migrations from earlier updates.

```sh
cd /Users/hovo/Desktop/ByteRival
git fetch origin
git switch main
git pull --ff-only origin main
git merge --ff-only feature/byterival-neural-digital-arena
npm ci
npm run build
git rev-parse HEAD
git push origin main
```

Only after approval and backup verification, select the verified SHA in Render **Manual Deploy**. Check health, lecturer login, an existing historical report, a verified room join and a guest-enabled practice room. For a release rollback, redeploy the last compatible Render SHA and retain additive migrations. Use a separate recovery database for any restore rehearsal.
