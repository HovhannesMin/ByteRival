# Review Auriqade locally

From this checkout, start the preview with `npm run preview:auriqade`. If it is already running, open [the lecturer workspace](http://localhost:5379/) or [the student join page](http://localhost:5379/join). The preview seeds and opens only `data/auriqade-rebrand-preview.sqlite`. It uses the existing documented fictional demo login in [README](README.md), and the demo is unavailable in production.

For a phone on the same Wi-Fi, open the **Network** address printed by Vite. The Mac reported [192.168.65.235:5379/join](http://192.168.65.235:5379/join) during this review. The address may change after reconnecting to Wi-Fi.

1. Use the appearance selector on the landing, workspace, or student screen to try Light, Dark, and System. Use the language selector to check Armenian.
2. In the lecturer workspace open a published quiz in Quiz Library and use **Host a live quiz**. Select the existing assignment or group shown by the app.
3. Scan the room QR or enter its PIN and a nickname in the student view. Use another browser profile for a second student.
4. Start the game, answer, reveal, and finish. Check the podium, report and cumulative group board.

The reviewed Chrome captures, restored-fixture comparison and load summaries live in the ignored `data/auriqade-review/` directory. The media and rosters in the screenshots are fictional. [Brand guide](docs/BRAND.md) · [Baseline inventory](docs/REBRAND_BASELINE.md) · [Controlled release and rollback](docs/PRODUCTION_RELEASE.md)

## Compatibility allowlist

| Retained identifier | Reason |
| --- | --- |
| `quizarena`, `quizarena_app`, `quizarena_loadtest` | Existing database, schema, and guarded load-test database. These names remain operational until approved changes. |
| `data/quizarena.sqlite`, older preview paths and backup names | Existing local databases and identifiable historical recovery points. |
| `origin` and the QuizArena GitHub repository; the existing Render resource | Existing provider integrations. Later changes require owner approval. |
| `qa.*`, `qa_staff`, `qa_p_*`, `x-quiz-client`, load test key names | Existing browser preferences, cookies, dev proxy and staging interfaces. |
| `quiz_arena_ready`, synthetic URL parsing base in the socket module | Existing monitoring/readiness consumers and internal URL parsing. |
| Existing HTTP routes, QR parameters, share tokens and `room:*` socket event names | Compatibility with existing classroom links, sessions and clients. |
| Fixture demo email and password, previous release docs and copyright notices | Existing fictional demo identity and accurate historical provenance. |
| Character IDs, asset paths, migration filenames and saved room theme identifiers | Historical participant, room and data integrity. |

To inspect the approved V1.3 baseline after committing or otherwise preserving your local edits, stop this preview and run `git switch --detach pre-auriqade-rebrand-stable`. Start that revision using its existing V1.3 preview guide and SQLite file. Return using `git switch feature/auriqade-aurora-rebrand`. Both references were created at `0637ffd381b52511f5c3169c4b3038941af2f2a7`.

## Verification results

| Check | Approved V1.3 baseline | Auriqade |
| --- | --- | --- |
| TypeScript, lint, production build | Passed | Passed on Node 24.22.1 |
| Vitest | 29 passed | 29 passed on SQLite and 29 on isolated loopback PostgreSQL |
| Chrome classroom workflows | 2 passed | 2 passed on SQLite and 2 on loopback PostgreSQL |
| Responsive coverage | Existing English/Armenian cases | 320, 375, 390, 430, 768, 1024, 1280, 1440, 1920 and 2560 px. Checked page bounds and overlapping controls in the landing, workspace, editor and lobby. |
| Browser appearance | Saved lecturer light/dark | Persistent system/light/dark, system color changes, keyboard focus, Armenian webfont and reduced-motion check. Ran a separate dark room through lobby, question and answer lock. |
| Schema and historical fixture | Baseline imported into isolated PG | SQLite and PostgreSQL schema and row fingerprints matched across all 23 tables after the rebrand opened the earlier fixtures. Compared all 49 PostgreSQL indexes, constraints, and all 10 migration names. |
| Built app and HTTPS policy | V1.3 verification records | Local PostgreSQL smoke passed health, served brand assets, CSP/HSTS, demo rejection, cross-origin rejection, secure staff cookie and unauthenticated access denial. |

Early browser runs revealed an Armenian editor overflow, a question-media caption extending into answers, and a shared test-output collision. The layout fixes and separate test directories passed both final classroom runs. Browser tests used Chrome and emulated phone viewports. Sampled text and primary-action colors had minimum contrast of 4.86:1 in Light and 7.75:1 in Dark. Real-device Safari/Android compatibility and public-host behavior remain to be checked.

### Multiplayer comparison

Both Auriqade trials completed all ten rounds and passed persisted answers, ranking, cumulative-credit, duplicate-rejection and reconnect checks.

| Players | Auriqade ACK p50 / p95 / p99 | Accepted answers | Planned reconnects / unexpected disconnects | DB / media p95 | CPU time | Peak RSS |
| ---: | --- | ---: | --- | --- | ---: | ---: |
| 50 | 19 / 22 / 23 ms | 500 | 10 / 0 | 0.38 / 48 ms | 1.32 s | 226 MiB |
| 60 | 20 / 22 / 22 ms | 600 | 12 / 0 | 0.39 / 50 ms | 1.21 s | 234 MiB |

There were ten duplicate rejections per tier and no failed requests. The previous V1.3 SQLite records measured 22/23 ms p95 and 199/210 MiB peak RSS at 50/60 students. The new runs retained the acknowledgment target and measured higher peak memory. These are separate local process measurements with lightweight clients. The browser workflows independently exercised rendered pages, rather than opening 50–60 full browser windows. The older PostgreSQL 50-player result was 2,734 ms p95. No Render load qualification was performed.

The built entry JavaScript is 107.78 kB gzipped, up from 107.44 kB at baseline. Shared CSS is 19.52 kB gzipped, up from 16.71 kB. The separate Armenian WOFF2 is 26.8 kB and only requested when needed by glyph coverage.

### Actual visual evidence

The local `data/auriqade-review/preview/` folder contains matched V1.3 and Auriqade landing/dashboard captures, current light/dark desktops, Armenian mobile landing and join, character picker, dark room, reports, and navigation/error states. `data/auriqade-review/sqlite-browser/` contains live-question and reveal images, the interactive question types, Fair Play, editor, podium, shared board, individual and historical reporting workflow captures. Equivalent verification assets are in `data/auriqade-review/postgres-browser/`. Keep these fictional fixtures and images out of the release commit.

### Owner review gate

The implementation checkpoint is `c61a22d7ac0de088bb2f73e91f52227fcc67e319`. The release is ready for local review. The exact live Render commit, supported new hostname, production restore rehearsal and trademark/domain clearance remain pre-release checks. No production database, repository or hosting changes were made.
