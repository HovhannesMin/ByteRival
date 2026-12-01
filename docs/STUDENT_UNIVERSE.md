# Auriqade Student Universe

## Local review

Run `npm run preview:student-universe` from the Auriqade checkout. The launcher uses only `data/auriqade-student-universe-preview.sqlite`. It leaves the rebrand preview and real databases alone. The browser listens on port 5381 and the API on loopback port 5319. Open [the local workspace](http://localhost:5381/) or [the local Student Portal](http://localhost:5381/student). On a phone on the same Wi-Fi, open the Network address printed by Vite.

1. For an instant practice walkthrough, open the Student Portal and choose **Try as a demo student**. For the full verification flow, sign into the lecturer preview with `lecturer@quizarena.local` and `QuizArena-Demo-2026!`. This is a fictional development account.
2. On the phone, open **Create a student account**. Use a fictional email and a password of at least 12 characters. Copy **My student ID**. On the lecturer computer open **Menu → Student Experience → Student Accounts**, find **Arpi Aurora**, and choose **Link student ID**. Paste the student's ID and verify the account. Repeat with **Narek Aurora** for a classmate.
3. In **Quiz Library**, choose **Host live**. Choose a group, the **Game format**, and whether the room is ranked. Enable **Require verified student accounts** for an account-only room. Students sign into their portal and open the live PIN or scan the room QR. Completed eligible scores appear under the linked student and in the monthly official leaderboard.
4. Open **Practice Arena**. **Number Patterns Lab** is enabled for **Aurora Preview Group**. Select **Practice Alone** or **Create Private Room**. Select Classic, Lightning Round, Level Up Challenge, or Neural Challenge. A classmate can scan the QR or enter the new PIN after signing in to the portal.
5. Finish a game to review answers or start a rematch. **My Results** displays separate practice and classroom histories. **Monthly Leaderboard** offers a historical month picker and all-time standings for the student's active groups. The new preview accounts start with their own classroom totals.
6. In the lecturer menu, **Practice Permissions** controls access to each published quiz per group. **Allow public solo practice** adds the approved snapshot to the independent library for students with no group. **Practice Rooms** shows scoped activity counts. **Analytics → Monthly Leaderboard** supports revocable QR sharing for the selected month. **Management** contains Archive & Trash and CSV import. CSV preview shows row counts before import and flags uncertain identity matches for review.

## Rules and APIs

- Students can self-register without joining a group. Their account ID is independent of any lecturer's roster row. A lecturer links the exact ID to a student on their own roster. The link can be removed and is audited. Individual enrollment and access to the classroom remain controlled by the roster. Existing activated student accounts continue to work. Student sessions expire after seven days and use a separate same-origin HttpOnly cookie. Password settings use async scrypt with the same salt and digest format as the lecturer login.
- Practice is explicitly enabled for a published snapshot and group or for independent solo use. Independent accounts have no automatic membership, access to private quizzes, or official scores. Editing a published quiz suspends new admissions from the library until the lecturer enables the new snapshot. Existing authorized sessions use the original snapshot. Archiving or unpublishing the quiz or revoking the mode blocks protected room access. A superseded snapshot is unavailable for new reviews after a new grant.
- Practice has separate rooms, participants, answers, and results. Existing classroom eligibility and historical rankings still use the classroom tables. A practice host participates with the same view as their classmates. Ends and answers are durable, server-authoritative, and idempotent. A disconnected host can resume after signing back in. A completed room keeps prior results. A rematch creates one new room per source game and private participants join with the new PIN.
- Lightning, Level Up and Neural are available in the practice arena and in lecturer Live Host. A classroom room freezes its selected format in its snapshot. Verified account-only rooms resolve the account to the enrolled roster ID before accepting a participant. Lightning supports 5, 8, 10, and 15 seconds. It filters out long, structured, code and media questions. Level Up requires an author-set difficulty on each scored question and uses available difficulty stages in order. Neural uses one node per scored question and ranks on activated nodes, then practice points, with shared ties. Polls contribute zero points and activate no nodes.
- Official monthly totals use the existing first-eligible-attempt rule before filtering by the authoritative completion timestamp. Month boundaries follow the group's timezone, with Asia/Yerevan as the schema default. Historical data and all-time standings are preserved. A lecturer rematch uses the current published quiz on the same assignment and defaults to unranked. Selecting official ranking still applies the existing first-attempt rule.
- The student API is mounted under `/api/student` with `auth`, `register`, `activate`, `login`, `logout`, `password`, `preferences`, `home`, `library`, `leaderboard/:group`, and `practice` routes. The Socket.IO namespace `/practice` authorizes the room against the student session and active enrollment. Its `changed` event prompts an authorized state refresh. Its `answer` event accepts a question ID and selections, acknowledges after persistence, and has an idempotent HTTP fallback.
- Lecturer endpoints cover `/api/student-accounts`, `/api/practice-permissions`, `/api/practice-rooms`, `/api/archive`, `/api/students/import/preview`, and `/api/games/:room/rematch`. Permanent deletion requires an archived unused record and a fresh transactional dependency check. Activity stays under lecturer ownership.
- Existing Auriqade art, characters, and logos are reused. The Neural network drawn in the room and the new CSS animation are original project artwork. Theme and reduced-motion preferences work with the existing design system.

## Animation checklist

| Animation | Where to verify |
| --- | --- |
| Animated Aurora Waves | Lecturer and student login and dashboard banners. The pause button stops the ribbons and traveling signal. |
| Neural Network Pulse | Brand mark in the Aurora hero, loading mark, and brand hover. |
| Animated Dropdown | Lecturer's grouped Menu and expanding sections. |
| Smooth Page Transitions | Navigation between lecturer and student workspace pages. |
| Animated Counters | Actual classroom and student statistics. |
| Interactive Hover Effects | Game-mode cards and primary controls. |
| Animated Charts | Analytics and Reports graphs. |
| Countdown Animation | Classroom question intro and Lightning's timed ring. |
| Streak Celebration | Accepted consecutive correct answers in gameplay. |
| Animated Rank Changes | Classroom leaderboard movement. |
| Cinematic Podium | Winner cards and lights at the end of a classroom game. |
| Aurora Confetti | Classroom and practice victories, with a separate award reveal. |
| Animated Theme Transition | Light and Dark switching. |

Both the system reduced-motion setting and the in-app preference retain the static view. Motion is visual only.

## Verification and capacity

The fixture tests exercise migrations 001–010 upgraded to 011–013, historical results, independent standings, activation/reset concurrency, group authorization, answer secrecy, resume, reuse prevention, scoring modes and duplicate safeguards. The browser regression covers two classroom workflows and a lecturer-to-mobile Student Universe workflow. The browser registers an independent student, verifies the ID through the lecturer UI, joins an account-only classroom, and confirms that the 1,000-point official result appears in the December group standings. It also verifies the changing Aurora wave, pause and resume, reduced motion, the Lightning ring, Level Up progression and Neural completion. Browser images use fictional data and are written under the ignored Playwright output directory.

Use `npm run test:load:student-universe` for disposable loopback SQLite. For PostgreSQL use `QA_TEST_POSTGRES=1` with the direct connection to a **local disposable** database named `quizarena_loadtest`. The launcher requires a loopback server and a temporary load schema. It runs ten five-person practice rooms, then three practice rooms concurrently with a 50-person official classroom. The existing official load harness also ran at 50 and 60 on SQLite. These tests do not establish public Render capacity.

| Isolated scenario | Answer acknowledgments | p95 / p99 | Observed result |
| --- | ---: | ---: | --- |
| SQLite classroom, 50 | 500 | 22 / 23 ms | 50 results, 10 reconnects, 0 unexpected disconnects |
| SQLite classroom, 50 verified accounts | 500 | 21 / 21 ms | 50 results linked by ID, 10 reconnects, 0 unexpected disconnects |
| SQLite classroom, 60 | 600 | 21 / 21 ms | 60 results, 12 reconnects, 0 unexpected disconnects |
| SQLite practice, 10 rooms × 5 | 500 | 20.8 / 29.1 ms | 50 practice results, 10 reconnects, 0 unexpected disconnects |
| PostgreSQL practice, 10 rooms × 5 | 500 | 226.7 / 257.7 ms | 50 practice results, 10 reconnects, 0 unexpected disconnects |
| PostgreSQL mixed, 50 verified official accounts + 15 practice | 650 | 25 / 25 ms official, 43.8 / 51.7 ms practice | 65 results across both categories, 13 reconnects, 0 unexpected disconnects |
| PostgreSQL mixed, 50 official + 15 practice | 650 | 25 / 26 ms official, 65.8 / 75.2 ms practice | 65 results across both categories, 13 reconnects, 0 unexpected disconnects |

Mixed SQLite also passed and measured 61 ms p95 for official answers and 26 ms p95 for practice answers. The PostgreSQL practice-only burst peaked at 173 MiB server RSS, with 157 ms p95 database queue time and 2.6 ms p95 database execution time. The mixed run peaked at 193 MiB with 2.3 ms p95 database execution time in the classroom measurement window. The practice burst used 22.7% of one local CPU core over just over three seconds. These are loopback figures on a development machine. The local bursts verified every persisted answer, duplicate rejection, and separate score totals.

## Manual production deployment

The existing GitHub repo is `HovhannesMin/auriqade`. The live service is the Free Auriqade service at [auriqade.onrender.com](https://auriqade.onrender.com), linked to `main` with auto-deploy off. Prior verified deployment is `c46437f914f360e65f069ad4b986b1ac3c1f9207`. Live Neon uses database `auriqade`, schema `quizarena_app`, and the direct `DATABASE_URL_UNPOOLED` already in Render's environment. Database values stay private.

1. Review the tested local commit and the phone preview. Verify the actual live Render commit and Neon migration ledger. Confirm migrations 001–010 are present and a classroom is not active. Save a fresh encrypted production backup using the direct endpoint, verify its checksum, and restore it to a different isolated database. Compare academic row counts and official totals and rehearse migrations against the restore. Follow the [existing recovery procedure](PRODUCTION_RELEASE.md).
2. After release approval, verify the checkout and fast-forward the approved source. If the history differs, validate the actual merge in an isolated database before release.

```sh
git status --short --branch
git fetch origin
git switch main
git pull --ff-only origin main
git merge --ff-only feature/auriqade-student-universe
git rev-parse HEAD
git push origin main
```

3. In Render, select the approved exact commit and start **Manual Deploy** in the maintenance window. The app runs migrations at startup in one transaction and reports startup failure if a migration fails. If a DBA applies them separately using `npm run db:migrate`, use the approved release and independently verify the target. Avoid a concurrent deployment or classroom session while applying them. Keep the current connection and schema variables.
4. Inspect the build and start logs. Check `/api/health`, lecturer login, student registration, lecturer verification by ID, and account-only classroom entry, practice publishing and room join, official historical and monthly standings, and the current results count. Monitor acknowledgment latency, memory, and database connections.
5. For rollback, select the previously verified Render deployment. The additions leave the classroom tables and queries compatible with the old code. Keep the student and practice tables for a later re-release. Use an isolated recovery restore if there is actual corruption. Keep new classroom activity out of any destructive restore plan.

The rollback checkpoint for local review is `pre-student-universe-stable` at `3767408cf806397de3178ad0bb43fdbdd015adff`. Keep local scripts and screenshots out of deployment artifacts. Duplicate investigation and any subsequent exact-ID deletion are separate operations described in the [maintenance guide](STUDENT_DUPLICATES.md).
