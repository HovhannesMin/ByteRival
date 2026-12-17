# Architecture

## Public code practice and two-player matches

Migration 038 adds four independent competition tables with owner and membership checks. Lecturers can author problems even when execution is off. The battle router reserves idempotent attempts in a transaction, judges outside the database lock and ranks by receipt time. It snapshots public and private cases separately and freezes the provider profile. Only submitted work goes to the hosting lecturer. A failed infrastructure verdict voids the match, while an individual rate limit cannot void it. Source and run output are cleared after 90 days. No official score writes.

The original verified private broker retains exclusive access to assignments and hidden tests. Opt-in public practice uses the execution provider interface, a bounded arithmetic template, pinned compiler IDs and only public inputs. The Wandbox adapter sends four fields to a fixed HTTPS endpoint, forbids redirects, never retries POST and applies a single-process queue, rate window and circuit breaker. Shared limits would be required before scaling across processes. Practice records are excluded from solved counts. MFA-protected settings, probe evidence and dynamic provider status are separate from legacy broker settings. See [the Armenian guide](docs/WANDBOX_HY.md).

ByteRival is a modular Node and Express application. Vite builds a split React client, Socket.IO carries room state, and the async storage layer supports local SQLite and production PostgreSQL. The development proxy keeps the API, media and sockets on the same browser origin. A production process serves the prebuilt client alongside the API.

## Aurora Experience

The ByteRival UI uses bundled brand vectors, themed role-based surfaces and a shared CSS palette. A small same-origin startup script applies the system or saved browser preference before rendering. The interface theme is independent of the six persisted room themes. Existing lecturer audio and motion preferences, room palettes, character mappings, QR paths and session identities remain compatible. The rebrand renames the existing production database and schema in place. Startup checks their identities and the existing migration history before applying updates. The fictional review launcher explicitly uses its own SQLite file.


## Aurora 2.0 and the Multi-AI Engine

The revised workspaces share an intersection- and visibility-aware motion preference. The quiz studio renders the same authoritative interaction types as the editor. CodeMirror is loaded only when a coding problem is opened, and no publishing, grading, or judging logic depends on rendering.

Multi-AI validates configured routes, reserves request quotas before provider I/O, and keeps normalized attempt data separate from academic records. Local-only models handle private requests. Cloud requests use only explicitly approved text quiz routes with confirmed zero charges and no data collection. Classrooms do not share the inference queue. Ollama and llama.cpp are distinct loopback adapters. Private coding hints omit judge tests and assignments, and study guidance uses eligible practice topic totals only. See the [Armenian Aurora guide](docs/AURORA_2_HY.md).

## Personal quiz ownership and room admission

Migration 034 introduces an ownership record for each personal quiz. The backing quiz is always an unpublished draft under the non-interactive independent-learning workspace. Only an email-verified owner can edit the draft or launch it. Questions are frozen with the existing versioning mechanism when a room opens. The library lists metadata and counts without retrieving question bodies.

The shared PIN entry checks the private-practice namespace and the classroom namespace. Both engines allocate PINs under the same database transaction lock. Classroom admission still enforces roster and guest policies. Personal private-room admission requires a verified student session and the PIN. Room actions additionally require participation, and start and advance require ownership. Practice results remain in practice tables, so no route assigns official academic points to a personal quiz. Archiving preserves old rooms and attempt summaries. Deletion is reserved for quizzes without linked rooms.

Cloudflare Workers AI adds a catalog-only Quiz Studio route for verified learners and lecturers. It constructs the prompt from a server-owned topic and validated options, and independently caps calls each UTC day before provider I/O. It requires an operator-verified Workers Free account and restricted server credentials. The Cloudflare adapter uses Draft 2020-12 tuple schemas and validates every reply before returning a draft. Larger English and Armenian drafts use Llama 3.3 70B Fast with language-specific deadlines. A separate bounded review checks public AI drafts with explanations and suppresses explanations whose answer keys or rationale could not be confirmed. Both inference calls share the Cloudflare attempt limits. For Armenian public Python practice, Cloudflare instead selects bounded variants and the server constructs the Armenian questions, keys and explanations from the same Python rules. Production migration 035 extends the existing attempt constraint in place so its runtime privileges persist.

Interview and custom student studio inputs remain private. A structured response that fails content validation is recorded and may trigger fallback without disabling a healthy endpoint for other learners. Status uses the actual route settings and approved scopes. Unavailable production AI and judge integrations remain closed.

## Neural Digital Arena

The single lazy join route accepts manual PINs, QR prefills and guest link redirects through the existing join API. Six visual cells share one native text input. The character picker reuses the canonical IDs and native dialog focus management. A successful join can show a brief arrival effect in the existing lobby while the normal Socket.IO handshake runs.

The arena and Guest Workspace share a visibility-aware motion controller, resolution-capped wave rendering and original SVG neural decoration. Their decorative preference is local to the browser and independent of application timers and authority. See the [Neural Digital Arena guide](docs/NEURAL_DIGITAL_ARENA.md) for verification and rollback.

## Intelligence & Learning Universe

The new learning features reuse the four existing authorization contexts. Migrations 025–031 are additive and keep global feature flags in a separate table so the prior server can ignore new state. A private Super Admin session with recent MFA and an audited reason is required to change module settings or moderate code problems.

PWA caches contain a credential-free public offline shell and immutable Vite assets only. Learning analytics reads official results and stores bounded topic totals, per-question classroom counts without identities, and a learner's reference to a missed practice question without a submitted choice. Analytics writes are protected by a savepoint and cannot roll back authoritative grading.

The shared AI service enforces database-backed daily quotas and short process concurrency limits. It calls the provider outside database transactions and validates every reply. Document extraction uses a bounded worker with an empty credential environment. Interview turns and coding results stay independent of classroom points. The code queue sends bounded jobs only to an explicitly verified external judge. No learner source is executed by the ByteRival process. Coding assignment submissions are explicitly scoped to the authorized group, problem, and deadline. Only the owning lecturer can review shared solutions. Independent submissions and custom-input runs remain private.

See the [Armenian preview, administration and rollout guide](docs/LEARNING_UNIVERSE_HY.md).

### AI Engine 2.0

Verified workspace identities own separate chats. The existing public-mode records accept fixed catalog selections or free text explicitly marked for external educational processing. Each free-text submission requires consent. The server sends up to five bounded pairs with the prompt, filters common identifiers and credentials, and never converts a private chat to a cloud chat. Local-only providers are disabled in production. Groq streaming translates visible SSE content to transient NDJSON previews. Completion requires a valid final response, a live claim, and a second ranked-classroom check. Duplicate submission IDs return the committed result. A cancelled or truncated stream does not create a completed turn.

The same server gateway handles interviews, draft generation, practice guidance and private code hints. Eligible providers are selected by task, consent, account configuration, model allowlist, operator settings and cooldown. A small dated benchmark and seven days of task outcomes inform ranking. Each attempt reserves provider capacity before network I/O. One eligible alternative can handle recoverable failures with the same input policy. An explicit safety refusal stops routing. Daily usage is database-backed. The queue, live counters, cooldowns and rejected credential fingerprints are process-local. The single Render instance serves at most two concurrent calls, including at most one Ask AI call. The hard daily attempt ceilings are 240 for Groq and 30 for Cloudflare, including at most 120 and 8 chat attempts respectively. Provider limits also apply. These are ceilings, not guaranteed throughput.

The Control Center reads sanitized events and measured model samples. The separate alternate-provider probe omits the selected primary without recording a false failure. Only a recently authenticated Super Admin may change global settings. Restore the old compatible settings before rolling the server back. See [the release report](docs/AI_ENGINE_2_HY.md).

## Authority and identity

- Lecturer password digests use individually salted scrypt. The server stores digests of opaque browser and participant tokens. Cookies are HttpOnly and same-site, with Secure enabled in production.
- The app checks same-origin mutations, limits sign-in and room requests, and verifies lecturer ownership on administrative operations. Student access codes are generated with 60 bits of entropy, hashed and scoped by verified membership. Code reset reveals the replacement once.
- Each WebSocket connection authenticates for a single room and role. Participant tokens can be rotated by a verified rejoin. During a question, a player snapshot includes only that player's saved draft and the score from completed rounds. Correct flags and explanations stay server-side until reveal.
- Uploads accept authenticated PNG, JPEG, WebP and GIF with signature, decode and resource limits. Private media reads require workspace ownership or a verified player in a room that has reached the question. Vite excludes server files, secrets, repository internals and databases from local network serving.

## Answer retention

Migration `023_answer_retention.sql` marks existing rooms as retaining their historical details. New room creation sets the policy to discard participant submissions. Submission rows and drafts are temporary PostgreSQL or SQLite state while a game is open. Finalization saves the eligible results and deletes the submission rows in the same transaction. Cancelling or expiring a room also clears its temporary submissions. Published quiz versions keep their answer keys.

Classroom results persist for roster-linked participants and verified accounts in student-hosted rooms. Registered practice persists account-associated scores and aggregate standings. Brief, bounded in-memory podiums display final rankings for unlinked players without persisting their scores. Reports keep existing historical detail and exclude new rooms from per-question response analytics.

## Game state and results

The engine stores phase, timing, frozen quiz content, participants, rounds and answers through the database adapter. A six-digit PIN is unique among active games. Snapshots use stable answer IDs and a deterministic room shuffle. The countdown uses the server's recorded start and deadline. The authoritative server clock rejects late submissions. Duplicate answers are constrained by game, participant and round.

State progresses through the lobby, intro, active and closed question, reveal, round leaderboard, podium and completion. Timed phases resume from persisted deadlines after a restart. If a restart outlasts the current question, the server reveals that question and waits for the lecturer. A lobby or unfinished game expires after twelve idle hours. A cancellation retains records and grants zero ranked credit.

Each result is keyed by session and participant. Finalization writes ranks and completion in one transaction. Skipped rounds have zero points and are omitted from accuracy denominators. A zero-round finish is preserved with no ranked eligibility. Classic room creation freezes the lecturer's chosen ranking mode. Speed Based compares points, correct count, correct response time and stable student ID. Accuracy First awards 1,000 points for each correct eligible answer and compares correct count, points and correct response time, with shared places for exact ties. Results retain a unique storage position and an optional shared display place.

Joins and answer bursts for a room share transactions and use parameterized bulk inserts. Each answer keeps the timestamp captured as it arrives at the server. The database commit precedes acknowledgment. Room snapshots reuse one historical answer read and one set of public fields across viewers. Socket handshakes batch token lookups, and broadcast requests coalesce before querying the room.

Migration 019 defaults existing classroom and practice rooms to policy 1. Rooms created by the new release use policy 2. A draft is keyed by room, round and participant. Revisions resolve stale tabs and duplicate sends. The server records the receipt time of the last meaningful edit, excluding lecturer pauses. Closing a question finalizes one row per answered player and clears its drafts in the same transaction. Correctness and current-round scores appear at reveal. Browser timers request a fresh view of server state.

A Multiple Correct question awards a fraction of its timed full score equal to the share of correct options selected minus the share of incorrect options selected, clamped between 0 and 1. When every option is correct, only the correct share applies. The server rounds once. Only full correctness counts toward accuracy, streaks and correctness-based achievements. Polls remain unscored.

Cumulative results select the first eligible completed ranked attempt per assignment and student across history. The separate accuracy board divides total correct answers by total eligible questions over these sessions. Group and date filters apply to those credited attempts. If the earliest session is excluded, the next eligible attempt can take its place. Invalidation and restoration are audited. Group standings, reports and achievements are calculated from durable historical rows.

For historical rooms that retained all standings, the lecturer can link a nickname result to an active student in the same group after a game. The link supplies the student identity for profile history and cumulative results. It leaves the participant's sign-in identity, nickname and saved score intact. A unique database index limits each student to one result per game, including verified participants. Link changes and removals are audited.

## Guest Workspace and anonymous practice

Guest Mode uses a separate anonymous cookie and bounded in-memory sessions. The public catalog requires an owner-approved immutable quiz version, active publication and an active course. The grant also binds the approved description, and the server checks it again at session creation, access to the run, review and media delivery. Registered solo and group practice keep their own grants and storage.

The solo engine reuses practice mode selection, progress, score calculation, answer validation and answer rendering. The server releases only the current question and finalizes the latest accepted draft at the deadline for new runs. A guest can replay a permitted quiz. Guest runs expire after inactivity, and a restart ends them. The animated hero uses a resolution-capped Canvas loop that renders only when visible in an active tab and respects the visitor's motion preferences.

New live guest rooms require both a public quiz grant and explicit unranked room admission. The PIN and QR entry screen uses the same room eligibility check. The join transaction revalidates permissions, and a room-specific HttpOnly cookie lets the guest reconnect independently of their account and Guest Workspace sessions. A guest participant's marker prevents later linkage to a student record. Legacy rooms retain their original invite behavior. Verified classrooms and student-hosted private rooms continue to enforce group access. See the [guest launch, release and rollback guide](docs/GUEST_EXPERIENCE.md).

## Quiz publication and approved versions

The quiz draft remains in the quiz row. Publishing uses a single transaction to validate the draft, reuse or create an immutable quiz version, store approved metadata and apply the four access settings. An ordinary Save retains the current publication. Existing published quizzes use their legacy content until their next Save or Publish. A separate publication record then keeps the approved version, course, description, cover and ranking mode stable. Classroom, practice and guest authorization uses the approved content and audience. Historical game versions continue to be selected by the game record. See the [publication guide](docs/QUIZ_PUBLICATION.md).

## Account lifecycle and platform roles

Lecturer and student logins share asynchronous scrypt verification and retain their own hashed session storage, cookies and authorization boundaries. Confirmed accounts preserve their existing IDs and historical records. Existing accounts without verification metadata retain their previous login. The independent learner bridge remains segregated from academic workspaces and requires a student's one-time consent to link into a lecturer's roster.

Migration 018 adds recipient-bound invitations, purpose-scoped expiring tokens, pending lecturer applications, operator-provisioned administrator membership and account suspension. Lecturer approval creates a workspace transactionally. Resetting credentials or suspending an account revokes its sessions. New account-based classroom seats also check their bound session before accepting answers or sharing room state. Account requests retain hashed, purpose-scoped tokens and schedule delivery outside the database transaction and public response. Student and lecturer resends respect the existing recipient boundaries and cooldowns. Gmail API delivery uses a single server-side sending scope, short-lived access-token caching, explicit quota backoff and bounded concurrency. Startup checks authenticated Google HTTPS independently of app health. See the [Armenian Gmail guide](docs/GMAIL_EMAIL_HY.md). Guest mode remains an anonymous, separate authorization context. See the [system audit](docs/SYSTEM_AUDIT_2026-12.md).

## ByteRival Control Center

The single platform owner has a separate account, a strict HttpOnly cookie, encrypted TOTP seed, hashed one-use recovery codes and a recent-authentication requirement for changes. Initial setup needs a verified one-time email link and a separate local operator code. Migration 022 adds the independent owner session, setup, audit, settings, organization metadata and announcement tables. The previous lecturer-based administrator interface no longer authorizes access. Historical organization membership rows remain compatibility data and confer no organization-management authority.

Platform mutations are schema-validated and audited in the transaction that changes the record. Failure events contain safe action metadata. Existing academic history and frozen quiz versions remain in the original tables. Course and group transfers are limited to unused resources so existing results remain scoped to their original owners. See the [Control Center runbook](docs/CONTROL_CENTER_HY.md).

## Storage and recovery

The schema uses relational tables for the roster, quiz metadata, assignments, sessions, participants, answers, results, files and audit logs. Each quiz draft holds a structured collection of questions and answer options. Its immutable session version preserves the full playable content with stable question and option IDs. Course and group labels are live metadata. Participant display names and characters are copied into the session when joining.

Local development defaults to SQLite WAL mode. Production requires PostgreSQL in a dedicated schema. A one-connection pool uses a direct Neon URL and applies the schema search path to each new connection. An asynchronous FIFO lane serializes operations within an instance. An outer transaction checks out the connection and takes a PostgreSQL advisory lock. Nested transactions use savepoints. Socket broadcasts share a consistent snapshot and check current participant tokens. The server reuses or replaces idle database connections as needed. Run one server instance to keep Socket.IO presence and rate limits consistent. The demo seed is development only.

The production path, SQLite backup and restore procedures, and the PostgreSQL port are in [deployment](DEPLOYMENT.md) and the [README](README.md).

## Student Universe

Migration 021 separates pending independent email registration, organization discovery, academic enrollment and student-hosted practice. Registration creates a verified account only when its hashed link and registration password are confirmed in the same transaction. Registration mail uses a bounded dispatcher and Gmail includes the original ByteRival logo as an inline PNG alongside an independent plain-text alternative.

Organizations grant scoped administration for course discovery. A lecturer can review only requests for groups they own. A verified learner can be linked to an existing roster through a one-time consent code or enrolled against a new academic record that the lecturer explicitly approves. Existing course memberships and score records retain their original IDs. New discovery settings are private by default.

Student Live Hosting uses the classroom GameEngine with immutable version grants and a closed practice workspace. Student-owned rooms receive the same authoritative game phases and editable answers, with distinct indexes for hosts and registered players and no academic participant ID. A verified student host cannot access lecturer reports. Guest seat creation is driven by the authoritative room policy. See the [Armenian user guide](docs/STUDENT_ENROLLMENT_HY.md).

New self-registrations require a password confirmation and an eight-digit email code. Pending registrations use migration 014 and expire after 15 minutes by default or after five failed attempts. The existing browser-bound challenge permits requesting a fresh code after the resend cooldown. A browser-bound HttpOnly cookie and hashed challenge protect fulfillment. PostgreSQL and SQLite serialize code consumption and account creation in one transaction. Existing student accounts and previously issued lecturer invitations retain their established flows.

Students self-register for a stable account ID under an independent learner workspace. The workspace cannot sign into the lecturer interface. Lecturer verification adds an owner-scoped link to an existing roster row. Game admission resolves a signed-in account through the active group membership and preserves the roster ID in the official participant record. Existing accounts linked directly to a roster remain valid. Hashed expiring invitations, salted password digests, hashed sessions and role-specific cookies protect activation, reset, and the student API. Both REST and the practice Socket.IO namespace validate room membership and the granted quiz snapshot. Socket notifications prompt clients to fetch an authorized view. The room host sees the same question and reveal data as participants.

Migration `011_student_universe.sql` adds `student_accounts`, `student_activations`, `student_sessions`, `practice_permissions`, `practice_rooms`, `practice_players`, `practice_answers`, `practice_results` and `student_import_identities`. Indexes cover session lookup and expiry, group permissions, active PINs, room timing, student practice history and import identities. The result and answer keys include the participant and room. Migration `012_student_universe_operations.sql` adds an official-rematch link and an optional calendar month on revocable group shares. Migration `013_student_registration_and_live_modes.sql` adds `student_account_links`, `public_practice_permissions`, and classically defaulted game-format and admission settings. Public solo use requires an explicit published permission and is independent of enrollment.

Practice rooms reference immutable quiz content, with server-validated targets, timing, and mode scoring. The roster and quiz version are shared with classroom play. Practice finalization writes exclusively to the practice tables. The official aggregate retains the existing first-attempt eligibility and calendar views filter completed sessions after resolving attempts. Student private history stays within the student's identity and current group boards require active enrollment. CSV preview and commit apply the same normalization and transaction checks. Archived records keep their relationships, and deletion checks them again inside the transaction.

See the [verified behaviors and runbook](docs/STUDENT_UNIVERSE.md) and [duplicate maintenance instructions](docs/STUDENT_DUPLICATES.md).

## Functional and topic references

The PIN lobby, host controls and podium flow drew on Kahoot’s public support material. The six course categories and their links come from the Academy course pages. ByteRival includes original local course covers, branding, avatar art and synthesized sounds. [Kahoot live hosting](https://support.kahoot.com/hc/en-us/articles/360039422694-How-to-host-a-live-kahoot), [Kahoot live game tips](https://support.kahoot.com/hc/en-us/articles/360039900153-Tips-for-hosting-a-live-game), [Picsart Academy AI Modern Software Developer](https://picsartacademy.am/en/courses/modern-ai-software-developer)

## V1.1 classroom experience

An additive migration stores the chosen room theme and monitoring mode. Shared answer payloads carry the original canonical index for the fixed color and glyph. A server-seeded Fisher–Yates permutation is stable per room, participant and question. Boolean questions and any question with shuffle disabled preserve canonical order. Answers still use bound stable IDs and the existing ingress clock. Only the first accepted confirmation persists.

Finalization stores an immutable bilingual achievement snapshot per result in the same transaction as the ranked scores. The snapshot holds the rule version, eligibility metrics and descriptions. Old results remain valid without a snapshot. Skipped rounds do not break streaks or enter award denominators. Missed eligible questions break streaks. Invalidating a session later changes its cumulative eligibility and preserves the original session snapshot.

Shared leaderboard capabilities live in a separate per-group table. Existing owner checks protect activation, replacement and revocation. The public response maps the existing cumulative leaderboard into five allowed fields, uses no-store and no-index headers, and never exposes the internal group or student ID. Treat the share URL as a bearer link.

Integrity signals use the existing authorized Socket.IO room membership. The server records a bounded timeline of deduplicated changes using server receipt time and provides a separate staff view. Browser focus is approximate. Connection interruptions, fullscreen exits and observed tab activity are distinct and carry no scoring consequences. No integrity timeline appears in student state, podiums or QR responses.

## V1.2 visual experience and multimedia

The shared character catalog supplies stable IDs and local Fluent artwork for lecturer and room views. A participant can choose a character on nickname join. The server validates the choice and stores the avatar with the participant. Verified students keep their roster avatar. A historical ID maps to safe artwork without changing stored identities.

Migration 008 adds nullable upload fingerprints and dimensions, and a unique index for owner-scoped deduplication. Media imports resolve and validate each HTTPS destination, pin an allowed IP, and revalidate each redirect. Static images are normalized to WebP and animation is retained for GIFs. Files are stored as database bytes. Versioned quiz structure holds media references, captions and accessible descriptions. Socket snapshots carry references for the visible question and never carry binary media.

Migration 009 adds a poll flag to rounds with a default for legacy rows. The engine records poll votes through the normal locking transaction. Poll rounds stay out of competitive rankings, award eligibility and scoring analytics. Poll-only sessions are kept for aggregate reporting and have zero ranked eligibility. Scored rounds retain the previous timing and tie-break rules.

## V1.3 Fair Play and interactive learning

An answer submission still uses the authoritative room lane and one row per game, participant and round. Exact-payload retries recover a committed answer after a lost acknowledgment. Code puzzles, typed answers and one-to-one matches serialize bounded payloads in the same answer record and reuse the existing point curve. Public state carries playable items and withholds solutions until reveal.

Migration 010 adds the opt-in fullscreen setting, extended Fair Play events and Question Bank. Monitoring checks the participant token, limits volume and deduplicates event IDs. Visibility, focus, network status and clipboard attempts are separate signals. The private report includes legacy events alongside new timelines.

Under the legacy room policy, student question screens block selection and clipboard actions on quiz content while questions, closed answers, or reveals are displayed, including in Off mode. Editable answer fields and lecturer views support ordinary clipboard use. Monitoring and Strict mode record copy and cut attempts in the owning lecturer's private timeline, including during reveal. Strict mode also records restricted context-menu actions. The app never reads clipboard contents.

Migration `020_integrity_delivery.sql` leaves existing rooms on their original policy. New rooms store a separate integrity policy and still take the mode from the authorized lecturer. Off does not monitor or restrict the clipboard. Monitoring observes supported behavior. Strict adds scoped clipboard, selection, context-menu and drag protections while maintaining editable answers and interactive puzzles. The on-screen notice and warnings use the existing bilingual UI.

The gameplay client correlates supported browser lifecycle changes and buffers observations per tab in session storage. The Socket.IO server accepts bounded ordered batches from the primary authorized connection for that seat. It rechecks current game membership and bound account sessions before transactional persistence. Sequence and event keys make retries idempotent, and timestamps come from server receipt. Late or missing coverage makes durations unknown. Window focus and server-detected disconnects are separate signals. The owner's private socket receives only a coalesced refresh signal. A fresh authorized HTTP request supplies the report with a polling fallback. Telemetry does not affect scores.

New completed rooms retain monitoring events and private reviews for 90 days by default. `INTEGRITY_RETENTION_DAYS` accepts 7–365. This cleanup excludes legacy rooms, academic results, answers and rankings. See the [lecturer guide](docs/INTEGRITY_GUIDE_HY.md) and [release verification](docs/INTEGRITY_RELEASE_HY.md).

Bank entries are owner-scoped. Independent copies carry a source ID and revision. Analytics reads completed immutable versions, rounds and answers. It aggregates by one author-provided topic per question and bounds the history per request. Fair Play data never participates in scoring or academic analytics.

### Code Universe study library
The authenticated read-only GET /api/learning/study/:role serves the public projection of the exercises from server/study-library.json. Student verification and lecturer sessions use the existing guards. /student/universe and /universe lazy-load the workspace. The local editor uses account-scoped sessionStorage in this browser tab and manual file export. It sends no code to a provider and cannot award points. This library is independent of execution permissions.

### Output competitions
The output-v1 profile uses migration 038's existing code_battles and code_battle_players tables. Legacy room reads exclude this profile. Each room holds randomized task snapshots, alias IDs, team membership, attempt IDs, solves and spectator access digest. Expected triples are hashed server-side with the room and task index. Received values and source files are not persisted by the competition endpoint. Writes use the existing database transaction lane. The /sprints Socket.IO namespace only signals a refresh. Authenticated API reads recheck room and active group access. Spectators use revocable links and see aliases. No judge provider is enabled. Do not roll back to a server that assumes all profiles are Wandbox JSON without preserving the output-v1 exclusions.

## Personal problem progress

Each authenticated role and account sees its own projection of the judge_jobs ledger. The actor/received index limits the work to the current account. Grouping by the library slug reads all retained verdicts, including older versions, in one aggregate. The immutable ordinal identifies the latest accepted solution. The judge transaction alone commits the verdict and the derived solve becomes visible atomically. No backfill writes or new privileges are needed. Keep a slug for compatible corrections. Assign a new slug for material revisions, retain the old library entry and never reuse an identifier for a different exercise. Review the trusted provider pins before upgrading WASI.

Only finished submissions with a recognized worker pin and matching case totals count. A run, incomplete verdict, outage, cancellation, private exercise or teammate award grants no personal result. Room verdicts appear after completion and pending checks. The previous source retrieval endpoint enforces ownership and hides code during active competitions. Source expires independently after the existing 90-day period. Displayed milliseconds measure judging duration. No per-submission peak memory metric is available. Bookmarks are bounded to known slugs under a scoped learning_settings key. The authenticated /problem-progress socket only signals invalidation, followed by an authorized read. This system never writes academic results.

## Online Judge

See [execution and competition operations](docs/code/online-judge.md). The web service authenticates, persists, orders and grades submissions. Only the loopback sandbox receives execution inputs. Hidden expected values and score calculation stay on the trusted side. Migration 039 leaves earlier rooms intact.

Judged competitions share a durable 60-job FIFO and one isolated worker. The room cap defaults to 50 with no new schema. Existing admin policy can reduce it. Lobby starts recheck all active memberships in one query, including account links. The authenticated judge availability check is rate-limited per account so a class can share an IP. Room invalidations coalesce over 1.2 seconds, status polling backs off with queue position and the deadline timer stops polling during final grading. Only authorized reads return room or submission details. Grades use server receipt time, independent of queue wait.
