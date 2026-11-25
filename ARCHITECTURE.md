# Architecture

QuizArena is a modular Node and Express application. Vite builds a split React client, Socket.IO carries room state, and Node's built-in SQLite driver provides local storage. The development proxy keeps the API, media and sockets on the same browser origin. A production process serves the prebuilt client alongside the API.

## Authority and identity

- Lecturer password digests use individually salted scrypt. The server stores digests of opaque browser and participant tokens. Cookies are HttpOnly and same-site, with Secure enabled in production.
- The app checks same-origin mutations, limits sign-in and room requests, and verifies lecturer ownership on administrative operations. Student access codes are generated with 60 bits of entropy, hashed and scoped by verified membership. Code reset reveals the replacement once.
- Each WebSocket connection authenticates for a single room and role. Participant tokens can be rotated by a verified rejoin. A player snapshot exposes the student's own answer lock and score with public presentation data. Correct flags and explanations stay server-side until reveal.
- Uploads accept authenticated PNG, JPEG and WebP with a size limit and signature check. Private media reads require workspace ownership or a matching player cookie and a publicly shown question in that room. Vite excludes server files, secrets, repository internals and databases from local network serving.

## Game state and results

The engine stores phase, timing, frozen quiz content, participants, rounds and answers in SQLite. A six-digit PIN is unique among active games. Snapshots use stable answer IDs and a deterministic room shuffle. The countdown uses the server's recorded start and deadline. The authoritative server clock rejects late submissions. Duplicate answers are constrained by game, participant and round.

State progresses through the lobby, intro, active and closed question, reveal, round leaderboard, podium and completion. Timed phases resume from persisted deadlines after a restart. If a restart outlasts the current question, the server reveals that question and waits for the lecturer. A lobby or unfinished game expires after twelve idle hours. A cancellation retains records and grants zero ranked credit.

Each result is keyed by session and participant. Finalization writes ranks and completion in one transaction. Skipped rounds have zero points and are omitted from accuracy denominators. A zero-round finish is preserved with no ranked eligibility. Session rankings use points, correct count, correct response time, then stable student ID.

Cumulative results select the first eligible completed ranked attempt per assignment and student across history. Group and date filters apply to those credited attempts. If the earliest session is excluded, the next eligible attempt can take its place. Invalidation and restoration are audited. Group standings, reports and achievements are calculated from durable historical rows.

The lecturer can link a nickname result to an active student in the same group after a game. The link supplies the student identity for profile history and cumulative results. It leaves the participant's sign-in identity, nickname and saved score intact. A unique database index limits each student to one result per game, including verified participants. Link changes and removals are audited.

## Storage and recovery

The schema uses relational tables for the roster, quiz metadata, assignments, sessions, participants, answers, results, files and audit logs. Each quiz draft holds a structured collection of questions and answer options. Its immutable session version preserves the full playable content with stable question and option IDs. Course and group labels are live metadata. Participant display names and characters are copied into the session when joining.

Local development and the shipped production server use SQLite WAL mode and SQL migrations. Both assume one running server process for consistent presence and in-memory rate limits. The demo seed uses fictional records in a separate development-only account. Its insertion is transactional and safe to rerun.

The production path, SQLite backup and restore procedures, and the PostgreSQL port are in [deployment](DEPLOYMENT.md) and the [README](README.md).

## Functional and topic references

The PIN lobby, host controls and podium flow drew on Kahoot’s public support material. The six course categories and their links come from the Academy course pages. QuizArena includes original local course covers, branding, avatar art and synthesized sounds. [Kahoot live hosting](https://support.kahoot.com/hc/en-us/articles/360039422694-How-to-host-a-live-kahoot), [Kahoot live game tips](https://support.kahoot.com/hc/en-us/articles/360039900153-Tips-for-hosting-a-live-game), [Picsart Academy AI Modern Software Developer](https://picsartacademy.am/en/courses/modern-ai-software-developer)
