# Auriqade rebrand baseline

The clean, locally approved QuizArena V1.3 checkout was `feature/fair-play-interactive-v1.3` at `0637ffd381b52511f5c3169c4b3038941af2f2a7`. Both `backup/stable-v1.3` and `v1.3-stable` resolved to that commit before implementation. The rebrand begins on `feature/auriqade-aurora-rebrand`. Its independent recovery references are `backup/pre-auriqade-rebrand` and `pre-auriqade-rebrand-stable`. The tracking ref for `origin/main` pointed to `2cb43f3`. The deployed Render commit is separately verified in the provider dashboard before any release.

## Inventory

| Surface and routes | Existing elements and interactions |
| --- | --- |
| Public front door and staff login at `/` | Brand, language, quiz join, login, pending/auth error/retry. Authenticated visitors see Overview, activity, courses, group leaders, recent sessions and drafts. |
| Workspace shell | Side and mobile navigation, breadcrumbs, account menu, language, appearance, sign-out, loading and error states. |
| `/courses`, `/courses/:id` | Cover/artwork, counts, groups, quizzes, cohort reporting, course forms, archiving and official course links. |
| `/groups`, `/groups/:id` | Filtering, cards, group form, enrollments, roster/code dialogs, import/export, assignment, cumulative scores, archived status and QR sharing. |
| `/students`, `/students/:id` | Search, forms, membership, code rotation, avatars, result detail and CSV. |
| `/quizzes`, `/quizzes/new`, `/quizzes/:id/edit` | Library and status filters, editor, autosave, ordering, timing and score settings, publish, duplicate, archive, assignment and host dialogs, media, JSON/CSV import/export. |
| `/question-bank`, `/question-analytics` | Bank search, categories and filters, pagination, source revision, previews, editor/apply dialogs. Analytics filters, charts, distributions, compatible historical sessions and aggregate-only polls. |
| `/join`, `/play/:id` | PIN, QR prefill, nickname, resume, character category picker, waiting room, connection, alerts, music/effects/motion/haptics. |
| `/host/:id`, `/sessions` | QR and PIN, lobby roster, host controls, fullscreen, room lock, round intro, question/timer, live submissions, reveal, round rankings, skip/cancel and finish. |
| In-room question types | Multiple choice, true/false, multiple select, Code Challenge, Code Puzzle, typed answers, pairs, GIF/image options and unscored Fun Polls. Instant answers and structured Submit use their existing paths. |
| Results and rankings | Round Top 3, final podium, poll finish, streaks, saved individual awards, `/leaderboards/:id?`, `/leaderboard/share/:token` and share creation, rotation and revocation. |
| `/reports`, `/reports/:id`, `/integrity/:id` | Completed history, response distributions, charts, filters, CSV, eligibility and nickname attribution, private Fair Play timeline and review. |
| `/settings`, fallback routes | Audio, reduced motion, appearance, audit, missing page, missing data, loading, connection recovery and error presentation. |
| Shared UI | Buttons, upload and media preview, form controls, language, empty/error states, native dialogs, tables, tabs, cards, badges, copy and chart primitives. |

The React/Vite client uses route-level lazy loading, four shared stylesheets, DM Sans and Space Grotesk, English/Armenian messages, six saved room palettes, canonical answer colors, CSS scene animations and generated game audio. The old lightning mark and unused hero image are branding. Six default course illustrations are replaceable presentation, while uploaded course covers stay intact. All 20 legacy avatar SVGs, 44 Fluent PNGs and their mappings are carried forward intact.

Express, Socket.IO and the database adapter share one Node process. The server owns room state, timing, validation and scoring. SQLite is local and Neon PostgreSQL is production. Startup reads migration files `001`–`010`. Inspection covered the auth, dashboard, roster, quiz, bank, analytics, game, result, sharing, upload, audit and health APIs, plus the Socket.IO room identity, answer and integrity flows.

## Name classification

- Replace the public title, metadata, logos, illustration, messages, loading/reconnection text, download labels and active documentation.
- Keep the deployment service and repository references pending approval. Keep the production database and schema, SQLite default path, migration ledger, environment keys, API paths, socket events, session cookies, storage keys, QR/share paths, room and character IDs, and historical checkpoints.
- The read-only database audit verified 23 tables, 10 migrations and 49 Neon indexes. It found an overprivileged role, ambiguity in private-room admission, and an older PostgreSQL load test that missed its latency target. The rebrand preserves the observed behavior and leaves those changes for separate work.
- Tests use isolated Vitest, Playwright and Socket.IO fixtures. Baseline and final benchmark evidence belongs in the local review guide.
