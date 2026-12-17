# ByteRival progress

Updated 2026-12-17.

## Personal Problem Arena

Added permanent per-account status from trusted WASI verdicts, live progress updates, bookmarks, difficulty and personal acceptance statistics, combined filters, paginated private solution history and code restore. No schema changes. Production read-only preflight identified two qualifying Accepted submissions across the two roles. Both runs were excluded.

Local verification included 131 tests in each database mode, nine learning browser tests, real Python submissions with reload and restart, English desktop and Armenian mobile, and real 50-person solo and team checks for individual credit. Run scripts/verify-progress.mjs with node --import tsx in the isolated judge fixture, then repeat with --persisted after restart. scripts/verify-battle50.mjs checks individual credit after each competition.

## 50-seat Code Battle (local verification)

Online Judge supports 50 individual seats or two teams of 25. Existing lower admin settings still apply. The compiler runs serially with a 60-job default queue, server receipt times, adaptive client polling and coalesced updates. No changes to the database schema, official scoring or hosting plan.

In isolated PostgreSQL, 50 fictional accounts on one IP joined over HTTP with 50 live sockets. Real WASI C, C++ and Python checked 950 cases per round. Solo submissions arrived in the final 3.5 seconds, with 125 ms p95 acknowledgement, 23.38 s through final polling, 50 accepted and 12,500 points. Teams recorded 106 ms p95, 21.53 s, two awards and 48 already-solved cancellations. Both rounds had zero disconnects and no duplicate scores. The 51st join was denied. Chrome verified lecturer and student selectors at 1440 and 390 px. Lint, build, 129 SQLite and 129 PostgreSQL-mode tests and nine learning browser tests passed. See scripts/verify-battle50.mjs and docs/code/online-judge.md. Render Free timing and capacity remain unverified. No production rollout.

## Verified execution pilot

Online Judge now grades C, C++ and Python on the versioned library and live sprints. Added 039, execution controls, a protected WASI worker and isolated regression tools. Local checks passed for 150 problems across 7740 executions, head-to-head, team and four-player challenge boards. Internal simulated queue results do not establish production classroom capacity. See docs/code/online-judge.md.

## Wandbox and Code Battle

- Rollback checkpoint pre-wandbox-20261213. Verified the private Neon backup against 80 restored tables. Migration 038 preserved all 79 existing non-migration tables in the local rehearsal.
- Verified C, C++ and Python with real Wandbox, compilation and runtime errors, a student duel, a lecturer-hosted round and Python from a local browser through the admin console and student editor. All accounts were fictional.
- SQLite and local PostgreSQL test runs passed 125 checks each. The browser suite had one classroom wait timeout which passed on rerun. The new consent and provider failure scenario passed. Lint and production build passed.
- Public arithmetic practice only. Hidden tests, arbitrary programs and larger competitions remain disabled. Production compiler verification and flags require fresh Super Admin authorization. See [Wandbox guide](docs/WANDBOX_HY.md).

## AI Engine 2.0

- Added consented English and Armenian free text and follow-ups, ownership checks, bounded context, live Groq answer streaming, safe Markdown and cancellation. Kept private inference separate and disabled it on the public service.
- Enabled opt-in processing paths for educational interviews, teacher and personal quiz drafts, and anonymized practice guidance. Existing global flags and routing remain under the MFA-protected Control Center. No new migrations.
- Added measured model comparisons, task-aware routing, diagnostics, limited fallback and a regression suite. Additional cloud integrations and code execution remain gated. Two independent cloud providers were verified with three models. The student work remains separate from official scores.
- See the [Armenian verification report](docs/AI_ENGINE_2_HY.md) for actual limits, test data, decisions and rollback instructions.

## Ask AI and a second free provider

- Connected a dedicated GroqCloud Free key alongside Cloudflare. The official models API returned an active GPT-OSS 20B model. Real English and Armenian JSON requests succeeded. A controlled Cloudflare 429 routed to real Groq inference.
- Added Ask AI in the authenticated workspaces with separate budgets, owned conversation history, cancellation, idempotency and ranked-game authorization checks. The cloud path accepts a fixed public topic and follow-up catalog. Free-form messages are eligible only on private providers.
- Rehearsed migrations 036 and 037 in a socket-only restore of a fresh Neon backup. The fingerprints of 15 protected tables matched production and the rehearsed migration. Large mixed English generation continues to use Cloudflare because the eight-question Groq response failed validation.
- See [the Armenian provider and release notes](docs/MULTI_AI_ASK_RELEASE_HY.md).

## Cloudflare Workers AI

- Added the public-topic Quiz Studio route, daily attempt ceiling and structured output validation. The Cloudflare path is restricted to built-in topics and the production switch requires a verified Workers Free account.
- Enabled the catalog-only module on Render Free with a scoped Workers AI token. The first live mixed-format request exposed a schema dialect mismatch. The adapter now sends Cloudflare Draft 2020-12 tuples and disables optional model reasoning. The corrected request passed a real three-question Python smoke test. Larger English and Armenian drafts use Llama 3.3 70B Fast with respective 35- and 58-second provider deadlines and start at eight questions. An independent Free-tier review withholds unsupported explanations. A real review rejected a Python list-versus-sum contradiction and preserved a valid control. The reviewed Armenian Python draft still contained poor wording and duplicate choices, so the Cloudflare route now selects bounded variants while the server derives the Armenian prompts, keys and explanations together. [Cloudflare activation and rollback](docs/CLOUDFLARE_QUIZ_STUDIO_HY.md)

## AI platform repair

- Added a verified-student studio and private library for independent and enrolled students. Reused immutable quiz versions and the student practice engine for solo and private multiplayer. The unified PIN page handles both practice and classroom rooms, including legacy QR links.
- Fixed invalid AI content affecting subsequent requests and made availability match routing and privacy scope. Tested all eight formats, partial credit, private ownership, archival, and official-score isolation on SQLite and PostgreSQL.
- Rehearsed migrations 025–034 on an isolated restore of a fresh Neon backup. Fourteen protected tables matched by row fingerprints through migration, including official results. See the [Armenian release and verification notes](docs/AI_PLATFORM_RELEASE_HY.md).

## Aurora 2.0

- Added new interview, quiz studio, Code, analytics and Super Admin workspaces, motion-quality controls and an updated PWA install guide.
- Implemented Free-Only AI routing, validated structured replies, private local-only processing, bounded fallback, request quotas and audited provider health. Verified 84 tests in each database mode and rehearsed migration 032 on 75 prior tables.
- Review the [Armenian Aurora guide](docs/AURORA_2_HY.md). The branch is local and has not changed the live deployment.

## Student Portal navigation

- Grouped the existing student destinations into Learn, Live quizzes and Progress. Kept Overview and Settings in the navigation header and added a compact mobile disclosure with the current page.
- Verified Light and Dark themes, Armenian and English labels, optional module visibility, keyboard focus, and 320–1920 px boundaries. The existing mobile student classroom scenario, 87 automated tests, lint and the production build passed.

## Free AI follow-up

- Verified Ollama and llama.cpp with real loopback inference, configured zero cloud billing, and verified failover. Cloud credentials have not been created. OpenRouter lacks explicit per-request price evidence for the checked catalog models.
- Added optional private coding hints, study guidance from practice totals, task routing and per-model controls. Rehearsed migration 033 with 76 prior tables and verified local gameplay with up to 100 students, including a 50-student run during real AI traffic.
- See [the Armenian provider inventory](docs/FREE_AI_PROVIDER_INVENTORY_HY.md). Production remains untouched.

## Intelligence & Learning Universe

- Added local PWA, learning analytics, shared mockable AI quiz and interview workflows, isolated coding gateway integration, coding assignments and independently gated Super Admin controls.
- Rehearsed migrations 025–031 on the previous schema with fictional history in SQLite and PostgreSQL. All 64 previous tables retained their rows. Verified local 50- and 100-student classrooms with 500 and 1,000 answers.
- This branch stays local. The preview uses fictional data and mock AI. External AI and an independently verified code-execution service remain release prerequisites. See the [Armenian verification and rollout guide](docs/LEARNING_UNIVERSE_HY.md).

## Public beta audit

- Completed read-only inspection of production and isolated SQLite, PostgreSQL, Chrome, WebKit and load testing. The load tests passed up to 500 classroom players on the local Mac. That environment does not establish cloud capacity.
- Added all-eight-type question CSV and improved structured import feedback. Added six-digit MFA enrollment guidance and browser coverage for all Control Center sections and question round trips.
- Production remains on the previously deployed Control Center release. See [the Armenian audit](docs/audits/BYTERIVAL_PUBLIC_BETA_AUDIT.md).

## Public beta staging

- A separate Render Free service using fictional data passed one private, ranked 10-question room with 50 and 100 simultaneous students from the same client IP. The first 100-student setup encountered a staging restart. The 100-student retry and a separate 21-minute 46-second classroom-paced run each confirmed 1,000 answers and 100 unique results. See [the Armenian staging report](docs/audits/BYTERIVAL_BETA_STAGING_HY.md) for timings, scope, and remaining production checks.
- Staged a limited PostgreSQL runtime role and verify-only application startup. Rehearsed migrations 023–024 on the prior schema with fictional historical results and confirmed preservation of the existing tables, login, and standings.
- Added a durable, encrypted queue for authentication challenges. Tested one-time verification and no duplicate delivery after a simulated worker restart in isolated SQLite and PostgreSQL. Delivery tests used only mock outboxes.

## Public beta recovery and Gmail verification

- Verified a fresh read-only Neon backup and recovered it into an empty local database. All 64 tables, 6,078 rows, 573 constraints, and 130 indexes matched. Rehearsed migrations 023–024 on a separate clone and preserved the historic responses and cumulative standings.
- Gmail accepted one real message sent by the local ByteRival adapter, and the authorized recipient confirmed seeing it. The existing production Render log also confirmed Gmail OAuth readiness. Production Render and GitHub main remained at `66ad541`.

## Answer retention

- New classroom and registered practice rooms keep submissions during play for scoring, automatic submission and reconnection. Completion or cancellation clears answer choices, per-answer timing and drafts. Existing room histories and published quiz versions are preserved.
- Saved classroom standings include only results associated with an identified student or an authenticated student host participant. Unlinked participants can view the final game standings for up to 15 minutes while the process stays up.
- Registered practice keeps account-level scores. Review shows the published answer key, and retry by incorrect answer remains available for older rooms with retained submissions.
- Verified on SQLite and isolated PostgreSQL, including browser flows, score recovery after restart, and the migration against a restored backup with matching history in 54 existing tables.

## Control Center

- Isolated a singleton platform owner and added password, verified invitation, TOTP, recovery, strict sessions and sensitive-operation confirmation. Lecturer-based platform administration and organization manager authority are disabled.
- Added organization, lecturer, user, academic, quiz, room, email, security and operational controls. Added server-side policy settings and audience-scoped announcements. Added manual student verification for mobile email clients that do not open the link.
- See the [Armenian Control Center guide](docs/CONTROL_CENTER_HY.md).

## Student enrollment and live practice

- Added independent email-verified accounts, organization-scoped group discovery, lecturer approval and explicit linking to existing academic records, plus verified student hosting of individually permitted published quizzes.
- Fixed guest admission with stale authentication and separated practice results from academic points. Improved bilingual account emails with the original inline PNG logo and verified the template at desktop and phone widths.
- Restored a fresh Neon backup into isolated PostgreSQL. Migration 021 preserved all 45 pre-existing tables outside the migration ledger. The recovery rehearsal also checked 46 tables, 444 constraints and 97 indexes before the migration.
- The isolated 50-student enrollment run passed concurrent sign-in, verification, repeated approvals and three simultaneous student-hosted rooms. Existing Socket.IO load checks passed up to 60 participants locally. These measurements use local PostgreSQL and do not establish production capacity.
- See the [Armenian user guide](docs/STUDENT_ENROLLMENT_HY.md).

## Gmail API production release

- Render Free and GitHub `main` serve `02d41d011966ce67d46344767dedd0c2df839652`. Live deploy `dep-dcb8io8jo6nc73dq4860` logged `gmail_oauth_ready` and returned HTTP 200 from the health check. Independent student signup and lecturer applications are disabled.
- The fresh Neon backup restored all 46 tables into an isolated database. After deployment all 45 tables outside the migration ledger still matched the backup. No migration was added or applied.
- Local verification passed 58 unit/integration tests on each backend and 10 browser scenarios on each backend. The authorized test recipient confirmed the one real email sent from the local Gmail adapter. The live service verified OAuth over HTTPS, guest access, and production configuration. Live inbox delivery via account recovery is pending verification.

## Gmail API authentication email

- Added a Gmail API sender with a server-side renewal flow, bilingual MIME, explicit provider acknowledgments, safe quota backoff, and an independent OAuth startup check. Existing Brevo and Resend configuration remains available.
- Added student and lecturer verification resends and uniform public account-request responses. Student invitations, approvals, password recovery, existing accounts and guest admission retain their prior authorization boundaries.
- Verified inbox delivery to the authorized address from the dedicated Gmail account. See the [Armenian Gmail and release guide](docs/GMAIL_EMAIL_HY.md).

## Production integrity release on 2026-12-06

- GitHub `main` and Render Free serve `d1c968de15d459d98ecd3b4d128c69b4eee167a0` at [ByteRival](https://byterival.onrender.com/). Render deployment `dep-dcamrllg1s2s73bltugg` is live. No classroom or practice room was active at the deployment check.
- Production applied migration 020 on startup. All 45 pre-existing tables, excluding the migration ledger, matched the verified backup on their original columns. Guest entry, the PIN route, secure cookies, security headers, database health, and denial of anonymous integrity-report access passed.
- Signed-in lecturer/student workflows and official grading passed in isolated environments. See the [Armenian verification report](docs/INTEGRITY_RELEASE_HY.md) for browser and production test limits.

## Advanced Fair Play and private integrity monitoring

- New monitored rooms acknowledge and persist sequenced browser observations. The lecturer sees independently counted departures and returns, estimated or unknown durations, copy and cut attempts, fullscreen status, and connection health.
- Strict Mode scopes browser protections to quiz content and keeps answer inputs and puzzle interaction available. Participant question snapshots use an explicit allowlist. Migration 020 preserves older rooms and existing academic and integrity data.
- The [Armenian lecturer guide](docs/INTEGRITY_GUIDE_HY.md) and [technical verification report](docs/INTEGRITY_RELEASE_HY.md) cover deployment, recovery, browser limits and isolated classroom load tests.

## Production release on 2026-12-06

- Render Free and GitHub `main` serve `3213f5a0117c10df5421b81fa97c2847f8c984d2` at [ByteRival](https://byterival.onrender.com/). The previous live commit was `04a2bc1146baac9cfaa061ffa6c30367c67e6a21`. The release includes the authentication, editable answer, and guest admission changes.
- Restored all 38 backup tables into isolated PostgreSQL and matched their contents, 378 constraints, and 82 indexes. Rehearsed migrations 018 and 019, then confirmed both ran in production. All 37 pre-existing tables outside the migration ledger matched the backup after deployment.
- Verified live HTTPS health, protected routes, Guest Workspace, public quiz library, and PIN entry in Chrome's Android device profile. The authentication and editable-answer browser checks also passed against isolated PostgreSQL. Production has no configured email sender. Independent student registration and lecturer applications are off.

## Editable answers and guest room admission

- Migration 019 adds per-round revisions for live classroom and registered practice. New sessions save edits until the server closes a question and finalize one answer per player. Accuracy First continues to count only fully correct answers. Multiple Correct partial points also apply in practice.
- PIN and QR admission check the published quiz and the room's guest settings. An eligible guest can join with an expired or unrelated student session. Guest room cookies restore the seat after a refresh or restart without creating a student record.
- The isolated SQLite and PostgreSQL trials verified 50 roster-authorized students and rooms with 50 and 60 guests through 10 questions each. Two concurrent 25-player rooms also completed three rounds each. The 50-guest PostgreSQL p95 edit acknowledgment was 26 ms. The 60-guest PostgreSQL p95 was 25 ms. Both trials verified each finalized answer, result and reconnect.
- The rollback checkpoint is `pre-editable-answers-stable` at `74e5cdb`. See the [preview and verification guide](docs/EDITABLE_ANSWERS.md).

## Authentication and multi-user audit

- Added recipient-bound academy invitations, consent-based linking, feature-gated independent signup, lecturer email verification and administrator approval, account suspension, and password recovery for both roles. Existing passwords and roster identities retain compatibility.
- Additive migration 018 also binds new account-based classroom seats to live login sessions. Recovery and suspension revoke sessions without modifying saved results. Production applied migration 018 in the 2026-12-06 release.
- Isolated load trials completed 500 and 600 official answers on SQLite and 500 on PostgreSQL, with zero unexpected disconnects. The PostgreSQL ten-private-room burst revealed database queue contention. See the [system audit](docs/SYSTEM_AUDIT_2026-12.md) and [Armenian owner guide](docs/AUTHENTICATION_GUIDE_HY.md).

## Quiz publication and access

- The editor saves drafts separately from approved quiz content. The animated publication dialog manages Official Classroom, solo practice, student rooms and guest access with English and Armenian labels. Quiz Library links back to those settings.
- Additive migration 017 freezes the approved version for classroom and practice use. The pre-release Neon backup matched all 37 tables on isolated restore. The migration rehearsal preserved the existing rows and access. See the [publication and release guide](docs/QUIZ_PUBLICATION.md).

## Neural Digital Arena production release

- Render Free serves `072ab60e16d2eeb6e70ed780ff101190b13da14a` at [ByteRival](https://byterival.onrender.com/). The previous live commit was `b5fd81ea0866fb4558bc86ad22324293bbf0b5a6`.
- A private Neon backup was verified by restoring 36 tables into an isolated local PostgreSQL database. Rehearsed migrations 015 and 016 preserved the original columns. The production deployment applied both, and the 15 checked academic and account tables still matched the recovered backup.
- Verified live health, the new join page and motion controls, Guest Workspace, private-by-default guest quizzes, legacy PIN links and Student Sign In in Chrome. Render remains on the Free plan with manual deploys.

## Neural Digital Arena

- Rebuilt the single join page with responsive binary streams, neural traces, a perspective grid and flowing Aurora waves. The segmented PIN field and accessible character picker reuse the established join contract and avatar IDs.
- Shared the motion controller and Canvas layers with Guest Workspace. The arena links to existing student and guest access and uses real admission before the short lobby transition.
- Baseline `fa51944` is preserved in `backup/pre-neural-digital-arena` and `pre-neural-digital-arena-stable`. The [local review and release guide](docs/NEURAL_DIGITAL_ARENA.md) includes the before and after measurements and rollback instructions.

- Passed 38 automated tests and six browser workflows per database on SQLite and isolated PostgreSQL, including motion lifecycle, PIN editing, mobile layouts and successful joining. Type checking, lint and production build passed. In the 50-student trial all 500 answers persisted, with 21 ms p95 answer acknowledgment and zero unexpected disconnects.

## Guest Experience and animated Aurora

- Added Guest Mode entry, a lecturer-approved public quiz catalog, four compatible solo practice modes, private review and temporary guest results. Added explicit PIN/QR admission for unranked live rooms and kept guest results out of student records.
- Redesigned Student Sign In and public entry. The reusable Aurora banner animates waves, particles and gradients and supports Pause/Play, offscreen suspension, reduced motion and both appearance modes.
- Migration 016 adds guest permissions and a participant marker. The pre-update checkpoint is `pre-guest-experience-update`. See the [guest launch and release guide](docs/GUEST_EXPERIENCE.md).
- The local mixed trial verified 50 classroom students, 16 solo guests, four multiplayer guests and two registered practice students. It completed 500 verified classroom answers with a 20 ms p95 acknowledgment and zero unexpected disconnects. Production capacity remains unverified.

- Passed 38 automated tests and all five browser workflows on both SQLite and isolated PostgreSQL. Type checking, lint, the production build and a built-server PostgreSQL smoke check passed. Verified guest entry from both local sign-in pages, animation controls, private media and rankings.

- Join Friends now opens the main Join a Quiz form. Guest QR links and redirects preserve the PIN and guest-only admission.

## Student answer reveal

- The student view marks a submitted incorrect option with an X and the correct options with checkmarks after reveal. The cards retain their original option symbols. The feedback copy and labels support Armenian and English.

## Configurable classroom ranking

- Added Accuracy First by default for new quizzes and a Classic game override at hosting. Accuracy First now awards 1,000 points for each correct eligible answer. Speed Based keeps the existing per-question scoring settings.
- Added shared places, persisted score and rank views, private accuracy and official points boards, and CSV coverage. Migration 015 keeps earlier quizzes and sessions on Speed Based, while personal results and aggregate views use the preserved eligible-question counts.
- Passed 36 automated tests and four browser workflows on both SQLite and isolated PostgreSQL. Verified preserved legacy results, weighted accuracy, practice isolation, tie handling, and server-authoritative scoring. Type checking, lint and production build passed.
- A local Speed Based load regression completed 500 answers from 50 simulated students. Acknowledgment p95 was 23 ms with no unexpected disconnects. Production capacity was outside this test.
- The preview runs on a separate fictional SQLite database. See the [ranking, startup, release and rollback guide](docs/RANKING_MODES.md).

## ByteRival release

- Rebranded the app, bilingual navigation, vector artwork, application icons, metadata, QR and shared-link origin, package name, and local preview.
- Added student password confirmation and browser-bound email verification. Migration 014 adds expiring pending registrations. Production delivery requires a verified Brevo sender.
- Preserved both original database backends, existing account and game identities, legacy student invitation links, and historical score records.
- Passed the 33-test suite and all three browser workflows on both SQLite and isolated PostgreSQL. The isolated 50-student run completed 500 answers with no failed requests or unexpected disconnects and 20 ms p95 acknowledgment latency.
- Verified a private production backup and its independent local restore before testing migrations 011–014. All original application columns matched after the migration rehearsal. See the [release and recovery runbook](docs/PRODUCTION_RELEASE.md).
- Deployed the ByteRival release to Render Free and verified mobile registration, production startup, Socket.IO and the Auriqade redirect. The old QuizArena service is suspended by its owner. Real verification emails await a configured sender.


## Student registration, Live Host formats and motion

- Added independent student registration, private roster-ID verification, and verified-account classroom admission with automatic official score attribution. Public solo practice is an explicit permission.
- Added Classic, Lightning Round, Level Up Challenge and Neural Challenge to the lecturer's Live Host choices. Preserved the official first-attempt rules and made the authenticated student's monthly leaderboard available from game results.
- Completed the motion pass across the Aurora banner, logo/loading, menu, page navigation, counters, hover/press states, charts, countdown, streaks, rank changes, podium, confetti/awards and appearance switching.

## Student Universe local release

- Preserved `3767408cf806397de3178ad0bb43fdbdd015adff` at `backup/pre-student-universe` and `pre-student-universe-stable`. The approved source is on `feature/auriqade-student-universe`.
- Added secure roster-linked accounts, group-scoped practice access, solo and private multiplayer, three practice modes, rematch, monthly official leaderboards, CSV preview, and dependency-protected Archive & Trash.
- Tested upgrade and the official score boundary on isolated SQLite and loopback PostgreSQL. Load tests verified 50 and 60 official students on SQLite, 50 practice students across ten rooms, and 50 official students alongside 15 practice students. See [local testing and deployment](docs/STUDENT_UNIVERSE.md) for measurements and [duplicate management](docs/STUDENT_DUPLICATES.md) for the separate maintenance procedure.
- The preview uses `data/auriqade-student-universe-preview.sqlite`. This release stays in the local checkout for owner review.

## Infrastructure naming

- Renamed the local checkout to `/Users/hovo/Desktop/Auriqade` and restarted the existing SQLite preview. Verified the previous Git revision, branch, working-tree state, original preview file, configuration, and backup directory.
- Renamed the existing GitHub repository to `HovhannesMin/auriqade`. Verified the repository identity, original default-branch commit, GitHub redirect, and local access via the updated `origin`.
- Verified the encrypted-disk production backup in a private local folder and restored it into a separate local database. Checksums and fingerprints matched for all 23 tables, 49 indexes, 221 constraints and 10 migrations. The PostgreSQL 18 client generated the backup and restored it as a SQL stream on the isolated PostgreSQL 19 server.
- Deployed `c46437f914f360e65f069ad4b986b1ac3c1f9207` from GitHub `main` to the Auriqade Render Free service at `https://auriqade.onrender.com`. The old service forwards web links with their paths and query strings.
- Renamed the production Neon database in place to `auriqade`. Verified that its identity, contents of all 23 tables, and migration ledger matched before and after the rename. Verified public HTTPS, the student join page, health, and the dashboard authentication boundary.

## Student question copy protection

- Scoped copy blocking to the student question panel through answer reveal, including the default Monitoring mode. Typed-answer inputs, lecturer views, and other pages support clipboard use.
- With monitoring enabled, blocked copy and cut attempts are recorded in the private integrity timeline with the question number. Off still blocks copying quiz content and collects no Fair Play events.

## Auriqade local rebrand

- Verified the approved V1.3 baseline at `0637ffd381b52511f5c3169c4b3038941af2f2a7` and created the pre-rebrand branch and tag.
- Implemented the original Neural Network identity and Aurora Experience, with a self-hosted Armenian font, system/light/dark appearance and a proportionate 16–20 px type scale. Existing character art and identifiers are preserved.
- Verified the two classroom browser workflows on both isolated SQLite and PostgreSQL, including ten English and Armenian viewport widths, control spacing, historical results and cumulative standings. Node 24 type checking, lint, 29 regression tests and the production build passed.
- On local SQLite, 50 and 60 fictional students completed ten questions each, with 500 and 600 accepted answers, 22 ms p95 and zero unexpected disconnects. Render capacity remains unverified.
- All 23 table definitions and data fingerprints matched after opening equivalent isolated historical fixtures with the rebrand. No rebrand migration was added. The temporary preview uses only `data/auriqade-rebrand-preview.sqlite`.
- See the [local review](AURIQADE_LOCAL.md), [brand guide](docs/BRAND.md), and [approved-release runbook](docs/PRODUCTION_RELEASE.md). The owner approved the initial Auriqade cutover.

## V1.3 local preview

- Created the V1.3 branch from verified V1.2. Recorded `backup/stable-v1.2` and `v1.2-stable`, and verified SQLite snapshots with durable media.
- Added private Fair Play timelines, scoped Strict copy deterrence, return warnings, and optional fullscreen monitoring. Single-choice answers lock on the first accepted click.
- Added Code Puzzle, Type the Answer, Match the Pairs, a revision-aware Question Bank, and historical question and topic analytics.
- Migration 010 preserved 20 legacy tables and cumulative standings in isolated SQLite and PostgreSQL. Local multimedia and structured-question load trials passed at 50 and 60 students.
- Type checking, lint and production build passed. All 29 tests and both Chrome classroom workflows passed on SQLite and loopback PostgreSQL.
- The preview, backup and rollback instructions, and test results are in [V1.3_LOCAL.md](V1.3_LOCAL.md).

## V1.2 local preview

- Started the isolated `feature/visual-experience-v1.2` branch from approved local checkpoint `32bb30d`, which includes C.
- Updated the visual system and localized character selection. Bundled 44 MIT-licensed Fluent avatars and preserved legacy character IDs.
- Added durable GIF and image uploads, guarded URL imports, accessible media options, and aggregate Fun Poll results independent of competitive ranking and awards.
- Verified both additive migrations with the previous release on SQLite and loopback PostgreSQL. All 20 legacy tables compared equal before and after. The 50-player multimedia load test passed with 500 answers, 200 media requests, and zero unexpected disconnects.
- The preview uses a separate ignored SQLite file with fictional data. The local walkthrough, test output summary and future release procedure are in [V1.2_LOCAL.md](V1.2_LOCAL.md).

## V1.1 local preview

- Added C to the Code Challenge language picker and validation, with a JSON round-trip regression test.
- Preserved the staged load-testing work in checkpoint `079adb4` on `feature/visual-gameplay-v1.1`. Added 30 MIT-licensed characters, six saved room themes, per-student shuffling with canonical colors and icons, and explicit answer confirmation.
- Added localized streak effects, versioned achievement snapshots, personal results, sortable lecturer results and a separate fullscreen classroom view. Historical scores and the existing cumulative board are preserved.
- Added revocable group QR sharing, Code Challenge authoring and import/export, and optional focus monitoring with private live and historical reports. Browser focus data carries no scoring consequences.
- The 50-client isolated SQLite load trial passed. All 500 answers, 50 rank and award snapshots, rejections, and cumulative totals matched. Ten planned reconnects recovered and no unexpected disconnects occurred. Acknowledgments were 21 ms p95 and 22 ms p99.
- Type checking, lint, and the Node 24.22.1 production build passed. All 21 tests and the five-student browser workflow passed on SQLite and an isolated loopback PostgreSQL instance. Reviewed desktop lobby, mobile gameplay and QR leaderboard, tablet results, and fullscreen award navigation.
- The preview uses `data/quizarena-v1.1-preview.sqlite` and is available at `http://localhost:5373/`. See [V1.1 local walkthrough](V1.1_LOCAL.md). All application and database testing ran locally. No cloud service, deploy config, or production data changed.

## Neon PostgreSQL and Render

- Ported the game, API, reports, and account tooling to the async storage adapter. Production requires PostgreSQL. SQLite remains the local default. Added a production health endpoint, Render Free Blueprint, and deployment guide.
- Created the `quizarena` database in the existing Neon project. Verified the fresh SQLite backup's integrity and foreign keys, then imported all 16 application tables into `quizarena_app` in one transaction. Canonical comparison matched every transferred row, including 144 students, 10 quizzes, 29 games, 2,770 answers, and 277 results. The original SQLite database and ignored backup remain available.
- Updated the two ignored local Neon connection URLs to use `quizarena`. Repeating the import confirmed the same contents without duplicate rows. The built production server returned a successful database health response and served the frontend from the imported schema.
- A production smoke test on a disposable Neon schema verified regular lecturer login, Secure and HttpOnly cookies, a private PNG upload, and both the login session and exact image bytes after restarting the server.
- Type checking, lint, and the production build on Node 24.22.1 passed. All 15 tests and the five-player browser workflow passed in both SQLite and Neon modes. The Neon browser test verified simultaneous answers, the timer and podium, direct comparison of saved PostgreSQL scores, cumulative rankings after restart, replay deduplication, and nickname attribution. The remote browser fixture uses a longer timer to account for Mac-to-Neon latency.
- The import has one demo lecturer. Provision a regular lecturer before classroom use. Render configuration is local and no public service has been deployed.

## Implemented

- Local development services run from this checkout. SQLite migrations apply at startup, with a separate migrate command. The optional demo contains six courses, 12 groups, 144 fictional students, six ten-question published quizzes, three drafts and 25 completed sessions.
- Lecturer setup, login, course and group management, multi-group rosters, CSV import, private student access codes and 20 original characters.
- Reusable quiz library and editor, three question types, draft autosave, import templates, assignment management, image upload and immutable played versions.
- Private Socket.IO rooms, PIN and QR joining, ranked and guest practice modes, reconnection and synchronized server deadlines.
- Answer reveal and distributions, round Top 3, final podium, historical reports, student profiles and group-specific cumulative Top 5 with duplicate-attempt prevention and eligibility audit.
- Classroom and mobile views, audio controls, reduced-motion support, date filters, analytics and CSV exports.
- Backup and restore procedures, a single-instance HTTPS deployment guide and a PostgreSQL production adapter.

## Verification

- Passed strict type checking, ESLint, production build and nine Vitest unit and SQLite integration tests.
- Passed the Playwright workflow using one lecturer and five independent student contexts in Chrome. It covers real-time questions, scoring, reconnect, podium, reports, persisted rankings after a backend restart, cross-group isolation and replay deduplication.
- Reviewed the populated demo dashboard, desktop lobby and podium, and mobile join and gameplay screenshots. Localhost and the advertised IPv4 LAN origin responded from this Mac. The development server denied direct database access.
- Smoke-tested the built production server locally using disposable data. It served the built dashboard, created the first account with a setup token, set Secure and HttpOnly cookies, and denied protected data to an unauthenticated request.

## Deployment boundary

- Local app only. No public hosting was provisioned.
- A separate physical classroom device and its Wi-Fi policies still need an on-site check. For remote classrooms follow the HTTPS guide. The deployment guide specifies one service instance.
- Kahoot’s public join page and support docs were reviewed. Its creator required sign-in and no authorized demonstration PIN was provided. QuizArena’s own classroom workflow was tested directly.

## LAN reconnection fix

- Reproduced an offline student after successful joining when Chrome used the HTTP LAN address. The first Socket.IO polling request omitted both Origin and Sec-Fetch-Site and was incorrectly rejected.
- Allowed development polling GET handshakes with absent fetch metadata. Cookie-based room authorization still verifies every connection. Foreign origins, explicit cross-site requests and originless direct WebSockets remain rejected. Production checks retain their configured HTTPS behavior.
- The classroom browser regression now sends one of five students through the actual LAN IPv4 origin. It failed before the fix and passed afterward through gameplay, scoring, podium and result persistence. Four handshake unit tests passed, alongside the nine existing tests, type checking, lint and production build.
- Restarted the local services with this fix. Existing room and participant records are preserved.

## Armenian interface and classroom access

- Added the English and Armenian selector to the lecturer and player screens. The browser remembers the choice. Quiz content and roster names render as entered.
- Simplified student joining to the room PIN and a nickname, with support for prefilled QR links. Nicknames are unique within the active room and participate in game results. Cumulative group scores credit verified roster identities.
- Removed account creation controls from the login page and moved lecturer account provisioning to the local `lecturer:create` command. Each new account gets its own course records and generated password.
- Refined the lobby, answer reveal and podium animations and checked the Armenian layout at mobile width. The full classroom test passed with one Armenian nickname player on the LAN and four verified players. All 13 unit tests, lint and the production build passed.

## Link nickname results to a student

- After a game, the lecturer can link a nickname result to a student in the game's group, correct the link, or remove it. The link appears on the report and updates student history and eligible group scores. It does not grant a nickname player access to the roster profile.
- The existing result and nickname are preserved. A unique database index prevents two results for the same student in one game. Changes are recorded in the results audit.
- Passed unit tests, type checking, lint, production build and the classroom browser regression. The browser test completed two games under different nicknames, confirmed their combined score under one student, and verified unlinking, duplicate protection and group isolation. The running local server has applied the schema update.

## Large-screen sizing

- Increased the default type and spacing scale to 150% at viewport widths of 1440px and above. Larger sidebar, controls and course covers follow this scale, and content grids reflow to fit.
- Fixed narrow header overflow in English and Armenian and allowed long metric labels and breadcrumbs to wrap.
- Verified login, dashboard, editor and live lobby at 320, 390, 768, 1024, 1440, 1920 and 2560px in both languages. The browser checks confirmed no horizontal page overflow, a 24px root size on large screens, and the compact 16px size below 1440px. The full classroom workflow passed.

## 2026-12-13 · Code Universe study release

Added 150 Armenian/English exercises and the existing lazy C/C++/Python editor for verified students and lecturers. Search, bookmarks, notes, tab-scoped drafts and local source downloads only. The release excludes judge credentials, reference solutions, hidden tests, execution, new competition routes and migrations. No academic submissions. Build passed. Multiplayer and regression runs deferred at owner request.

## 2026-12-14 · Live output competitions
New /sprints and /student/sprints. Fourteen built-in challenge types and one optional custom lecturer challenge per room. Students run their own code on their device, then submit three integers. These practice events have no automatic compiler judging or academic impact. Configured maximum 6, capacity unverified. Release build only per owner instruction, no additional functional or load tests.
