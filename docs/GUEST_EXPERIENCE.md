# ByteRival Guest Experience

## Try it locally

Use Node.js 24 and open a terminal in ByteRival.

```sh
cd /Users/hovo/Desktop/ByteRival
npm ci
npm run preview:guest
```

Open [localhost:5391](http://localhost:5391/) on the computer. On a phone connected to the same Wi‑Fi, open the **Network** address Vite prints. The address verified for this preview was [192.168.32.84:5391](http://192.168.32.84:5391/). The first run creates a separate fictional SQLite workspace at `data/byterival-guest-preview.sqlite` with two approved demo quizzes. Run the launcher with `QA_GUEST_WEB_PORT` and `QA_GUEST_API_PORT` if the default ports are in use.

Choose **Continue as Guest** on the landing page or Student Sign In. **Play Solo** opens the library. **Join Friends** takes an eligible PIN or a QR link. **Create a Student Account** opens the existing lecturer invitation activation flow. The existing email-verified Student registration is also available from Student Sign In.

If local frontend changes appear while the server still says **Sign in to continue**, restart that preview's API with the same checkout. The Guest preview launcher watches server changes. The existing local ranking preview at port 5387 was restarted against its own backed-up SQLite database. Its guest catalog is empty until a lecturer authorizes a quiz there.

## Lecturer permissions

In **Practice Permissions**, select a published quiz, then choose **Allow Guest Mode access** under **Public Guest Practice**. The catalog shows that permission's approved quiz snapshot. Publishing a quiz and granting registered student solo practice each leave anonymous access disabled. Changes to the title, description or questions require renewed approval. Drafts, archived quizzes and archived courses are hidden while inactive. Removing guest permission closes access to the guest catalog, active solo runs, their review and protected question media.

To admit guests to a live lecturer room, choose **Practice · standings stay unchanged** and **Allow guests with the PIN or QR link** in the host dialog. This shares that live quiz with guests who have the PIN. It is a room permission and does not publish the quiz to the solo catalog. The host's QR and Join Friends open the main Join a Quiz page with guest admission. Earlier guest links forward to that page with their original PIN. Verified classroom rooms and registered student private rooms keep their existing admission rules. Staff cannot link Guest Mode results to a student profile.

## Storage and limits

Migration `016_guest_practice.sql` adds the guest quiz permission table and a participant marker with a default of zero for existing rows. The existing quiz version table stores the approved snapshot. Anonymous solo runs and live-room tokens live in memory. The anonymous cookie is HttpOnly and SameSite Strict, with Secure enabled on production HTTPS. Solo runs hold one quiz per guest, and the service caps guest sessions at 180 and active or starting solo runs at 60 per instance. A quiz can contain up to 60 questions and 192 KB of serialized quiz content.

Guest sessions expire two hours after creation. An abandoned solo run expires after 20 minutes without a successful game action. Completed solo results expire after 15 minutes. Leave Guest Mode revokes the session immediately. A restart ends Guest Mode sessions and solo runs. Live practice rooms still use the game's durable records for their results, but guests need to rejoin an open room after a restart.

The server validates answers and timers and uses the existing practice scoring and question compatibility rules. Guest Solo writes zero roster, answer, score, achievement or history rows. Guest multiplayer results are unranked, have no student ID and cannot be linked later. Official rankings, reports, accuracy and achievements keep their existing eligibility rules.

## Local verification

```sh
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
QA_LOAD_VERIFIED=1 QA_LOAD_GUEST_MIX=1 QA_LOAD_TIERS=50 npm run test:load:local
```

All 38 automated tests and five browser workflows passed on both backends. A separate production-build smoke check on loopback PostgreSQL verified the health endpoint, public routes and secure guest cookie.

The existing PostgreSQL test commands also run with a disposable local database, with independent test schemas. Use `npm run test:postgres` and `npm run test:e2e:postgres` with the test server's loopback connection. The browser runs check desktop and mobile layouts from 320 to 1920 pixels, Armenian and English, dark and light appearance, and actual motion playback, pause, offscreen suspension and reduced motion. Playwright saves screenshots beneath the chosen output directory.

The mixed SQLite run completed a 10-question quiz with 50 verified classroom participants, 16 guest solo runs, four guest multiplayer participants and two registered private-practice players. It verified all 500 classroom answers and rankings, 40 guest multiplayer answers and completion of all solo and registered practice runs. The classroom answer acknowledgment p95 was 20 ms, guest multiplayer p95 was 25 ms and guest solo p95 was 31 ms. SQLite query p95 was 0.232 ms, peak server RSS was 227 MiB, and server CPU averaged 3.3% of one core. There were zero unexpected disconnects or failed requests. The test ran on a local computer. Render Free and Neon network performance remain unverified for this workload.

## Manual release and rollback

Production release requires a maintenance window and owner approval. Take a fresh direct PostgreSQL backup and verify a restore into a separate recovery database using the [production recovery guide](PRODUCTION_RELEASE.md). Rehearse all pending migrations on the recovered database, since the currently deployed commit may precede the ranking update too. Record the actual live Render SHA.

After the backup and rehearsal, use these commands to release the verified feature branch. An unexpected divergence stops the fast-forward merge and requires a new review before deployment.

```sh
cd /Users/hovo/Desktop/ByteRival
git status --short --branch
git fetch origin
git switch main
git pull --ff-only origin main
git merge --ff-only feature/byterival-guest-experience
npm ci
npm run build
git rev-parse HEAD
git push origin main
```

In Render, select **Manual Deploy** for the verified SHA. Startup applies pending additive migrations transactionally. Check HTTPS, health, staff and student sign-in, the empty guest library before opt-in, approval and revocation, one disposable solo run and one unranked guest room. Check a historical classroom report and the official points and accuracy leaderboards.

The local checkpoint is `pre-guest-experience-update` at `f4a693cfdf5d510c5419b13d8398d443265aa270`. Open it with `git switch --detach pre-guest-experience-update` from a clean checkout. For a production rollback, use the last verified compatible Render build and retain additive schema. If the prior build predates the ranking fields already used by classrooms, use an audited forward fix that keeps those fields and disables the affected guest path. Perform database recovery rehearsals on the separate recovery database.
