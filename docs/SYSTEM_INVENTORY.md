# ByteRival route, component and schema inventory

Source inventory for the authentication review. Routes and control locations describe source registrations. The system audit records which journeys passed in a browser.

## Browser pages

| Route | Source |
| --- | --- |
| `/leaderboard/share/:token` | [main.tsx:80](../client/main.tsx#L80) |
| `/join` | [main.tsx:81](../client/main.tsx#L81) |
| `/account/lecturer/apply` | [main.tsx:82](../client/main.tsx#L82) |
| `/account/verify/lecturer` | [main.tsx:83](../client/main.tsx#L83) |
| `/account/verify/student` | [main.tsx:84](../client/main.tsx#L84) |
| `/account/forgot/lecturer` | [main.tsx:85](../client/main.tsx#L85) |
| `/account/forgot/student` | [main.tsx:86](../client/main.tsx#L86) |
| `/account/reset/lecturer` | [main.tsx:87](../client/main.tsx#L87) |
| `/account/reset/student` | [main.tsx:88](../client/main.tsx#L88) |
| `/account/change/lecturer` | [main.tsx:89](../client/main.tsx#L89) |
| `/platform-admin` | [main.tsx:90](../client/main.tsx#L90) |
| `/guest/join` | [main.tsx:91](../client/main.tsx#L91) |
| `/play/:id` | [main.tsx:92](../client/main.tsx#L92) |
| `/host/:id` | [main.tsx:93](../client/main.tsx#L93) |
| `/guest` | [main.tsx:94](../client/main.tsx#L94) |
| `library` | [main.tsx:96](../client/main.tsx#L96) |
| `library/:quiz` | [main.tsx:97](../client/main.tsx#L97) |
| `solo/:room` | [main.tsx:98](../client/main.tsx#L98) |
| `/student` | [main.tsx:100](../client/main.tsx#L100) |
| `activate` | [main.tsx:102](../client/main.tsx#L102) |
| `register` | [main.tsx:103](../client/main.tsx#L103) |
| `library` | [main.tsx:104](../client/main.tsx#L104) |
| `practice` | [main.tsx:105](../client/main.tsx#L105) |
| `join` | [main.tsx:106](../client/main.tsx#L106) |
| `room/:room` | [main.tsx:107](../client/main.tsx#L107) |
| `leaderboard` | [main.tsx:108](../client/main.tsx#L108) |
| `results` | [main.tsx:109](../client/main.tsx#L109) |
| `settings` | [main.tsx:110](../client/main.tsx#L110) |
| `/student-accounts` | [main.tsx:113](../client/main.tsx#L113) |
| `/practice-permissions` | [main.tsx:114](../client/main.tsx#L114) |
| `/practice-rooms` | [main.tsx:115](../client/main.tsx#L115) |
| `/monthly-leaderboard` | [main.tsx:116](../client/main.tsx#L116) |
| `/archive` | [main.tsx:117](../client/main.tsx#L117) |
| `/import-students` | [main.tsx:118](../client/main.tsx#L118) |
| `/courses` | [main.tsx:120](../client/main.tsx#L120) |
| `/courses/:id` | [main.tsx:121](../client/main.tsx#L121) |
| `/groups` | [main.tsx:122](../client/main.tsx#L122) |
| `/groups/:id` | [main.tsx:123](../client/main.tsx#L123) |
| `/students` | [main.tsx:124](../client/main.tsx#L124) |
| `/students/:id` | [main.tsx:125](../client/main.tsx#L125) |
| `/quizzes` | [main.tsx:126](../client/main.tsx#L126) |
| `/quizzes/new` | [main.tsx:127](../client/main.tsx#L127) |
| `/quizzes/:id/edit` | [main.tsx:128](../client/main.tsx#L128) |
| `/question-bank` | [main.tsx:129](../client/main.tsx#L129) |
| `/question-analytics` | [main.tsx:130](../client/main.tsx#L130) |
| `/sessions` | [main.tsx:131](../client/main.tsx#L131) |
| `/leaderboards/:id?` | [main.tsx:132](../client/main.tsx#L132) |
| `/reports` | [main.tsx:133](../client/main.tsx#L133) |
| `/integrity/:id` | [main.tsx:134](../client/main.tsx#L134) |
| `/reports/:id` | [main.tsx:135](../client/main.tsx#L135) |
| `/settings` | [main.tsx:136](../client/main.tsx#L136) |

Nested Student and Guest routes use the corresponding parent URL. The default lecturer overview is `/`. The index child routes of the Student and Guest shells open their own dashboards.

## REST and media

| Method | Route | Source |
| --- | --- | --- |
| GET | `/api/health` | [server/http.ts:399](../server/http.ts#L399) |
| GET | `/api/auth` | [server/http.ts:403](../server/http.ts#L403) |
| POST | `/api/login` | [server/http.ts:408](../server/http.ts#L408) |
| GET | `/api/guest/session` | [server/http.ts:430](../server/http.ts#L430) |
| POST | `/api/guest/session` | [server/http.ts:431](../server/http.ts#L431) |
| DELETE | `/api/guest/session` | [server/http.ts:436](../server/http.ts#L436) |
| GET | `/api/guest/library` | [server/http.ts:448](../server/http.ts#L448) |
| GET | `/api/guest/library/:quiz` | [server/http.ts:455](../server/http.ts#L455) |
| POST | `/api/guest/solo` | [server/http.ts:458](../server/http.ts#L458) |
| GET | `/api/guest/solo/:room` | [server/http.ts:462](../server/http.ts#L462) |
| POST | `/api/guest/solo/:room/answer` | [server/http.ts:465](../server/http.ts#L465) |
| POST | `/api/guest/solo/:room/next` | [server/http.ts:469](../server/http.ts#L469) |
| GET | `/api/guest/solo/:room/review` | [server/http.ts:473](../server/http.ts#L473) |
| POST | `/api/guest/join` | [server/http.ts:481](../server/http.ts#L481) |
| POST | `/api/join` | [server/http.ts:487](../server/http.ts#L487) |
| GET | `/api/player/:room/leaderboard` | [server/http.ts:514](../server/http.ts#L514) |
| GET | `/api/player/:room/results` | [server/http.ts:544](../server/http.ts#L544) |
| GET | `/api/shared-leaderboard/:token` | [server/http.ts:560](../server/http.ts#L560) |
| POST | `/api/logout` | [server/http.ts:596](../server/http.ts#L596) |
| PUT | `/api/password` | [server/http.ts:602](../server/http.ts#L602) |
| PUT | `/api/preferences` | [server/http.ts:608](../server/http.ts#L608) |
| GET | `/api/dashboard` | [server/http.ts:613](../server/http.ts#L613) |
| POST | `/api/courses` | [server/http.ts:616](../server/http.ts#L616) |
| PUT | `/api/courses/:id` | [server/http.ts:632](../server/http.ts#L632) |
| PATCH | `/api/courses/:id/archive` | [server/http.ts:647](../server/http.ts#L647) |
| GET | `/api/courses` | [server/http.ts:656](../server/http.ts#L656) |
| GET | `/api/groups` | [server/http.ts:659](../server/http.ts#L659) |
| POST | `/api/groups` | [server/http.ts:662](../server/http.ts#L662) |
| GET | `/api/groups/:id` | [server/http.ts:680](../server/http.ts#L680) |
| PUT | `/api/groups/:id` | [server/http.ts:695](../server/http.ts#L695) |
| PATCH | `/api/groups/:id/archive` | [server/http.ts:712](../server/http.ts#L712) |
| GET | `/api/groups/:id/leaderboard-share` | [server/http.ts:725](../server/http.ts#L725) |
| PUT | `/api/groups/:id/leaderboard-share` | [server/http.ts:729](../server/http.ts#L729) |
| GET | `/api/groups/:id/leaderboard` | [server/http.ts:753](../server/http.ts#L753) |
| GET | `/api/groups/:id/leaderboard.csv` | [server/http.ts:757](../server/http.ts#L757) |
| GET | `/api/groups/:id/roster.csv` | [server/http.ts:774](../server/http.ts#L774) |
| GET | `/api/students` | [server/http.ts:788](../server/http.ts#L788) |
| POST | `/api/students` | [server/http.ts:791](../server/http.ts#L791) |
| POST | `/api/students/import/preview` | [server/http.ts:796](../server/http.ts#L796) |
| POST | `/api/students/import` | [server/http.ts:802](../server/http.ts#L802) |
| GET | `/api/students/:id` | [server/http.ts:820](../server/http.ts#L820) |
| GET | `/api/students/:id/results.csv` | [server/http.ts:823](../server/http.ts#L823) |
| PUT | `/api/students/:id` | [server/http.ts:838](../server/http.ts#L838) |
| PATCH | `/api/students/:id/archive` | [server/http.ts:850](../server/http.ts#L850) |
| POST | `/api/students/:id/code` | [server/http.ts:859](../server/http.ts#L859) |
| POST | `/api/students/:id/avatar` | [server/http.ts:865](../server/http.ts#L865) |
| PUT | `/api/groups/:group/members/:student` | [server/http.ts:878](../server/http.ts#L878) |
| GET | `/api/question-bank` | [server/http.ts:893](../server/http.ts#L893) |
| POST | `/api/question-bank/apply` | [server/http.ts:896](../server/http.ts#L896) |
| POST | `/api/question-bank` | [server/http.ts:902](../server/http.ts#L902) |
| PUT | `/api/question-bank/:id` | [server/http.ts:918](../server/http.ts#L918) |
| PATCH | `/api/question-bank/:id/archive` | [server/http.ts:927](../server/http.ts#L927) |
| GET | `/api/question-analytics` | [server/http.ts:934](../server/http.ts#L934) |
| GET | `/api/quizzes` | [server/http.ts:938](../server/http.ts#L938) |
| POST | `/api/quizzes` | [server/http.ts:941](../server/http.ts#L941) |
| GET | `/api/quizzes/:id` | [server/http.ts:973](../server/http.ts#L973) |
| PUT | `/api/quizzes/:id` | [server/http.ts:976](../server/http.ts#L976) |
| PATCH | `/api/quizzes/:id/publish` | [server/http.ts:994](../server/http.ts#L994) |
| PATCH | `/api/quizzes/:id/archive` | [server/http.ts:1033](../server/http.ts#L1033) |
| POST | `/api/quizzes/:id/duplicate` | [server/http.ts:1043](../server/http.ts#L1043) |
| POST | `/api/quizzes/:id/assign` | [server/http.ts:1060](../server/http.ts#L1060) |
| POST | `/api/games` | [server/http.ts:1091](../server/http.ts#L1091) |
| GET | `/api/integrity/:room` | [server/http.ts:1117](../server/http.ts#L1117) |
| PUT | `/api/integrity/:room/:player/review` | [server/http.ts:1121](../server/http.ts#L1121) |
| POST | `/api/games/:room/action` | [server/http.ts:1128](../server/http.ts#L1128) |
| GET | `/api/reports` | [server/http.ts:1138](../server/http.ts#L1138) |
| GET | `/api/reports/:id.csv` | [server/http.ts:1141](../server/http.ts#L1141) |
| GET | `/api/reports/:id` | [server/http.ts:1170](../server/http.ts#L1170) |
| PUT | `/api/reports/:id/participants/:participant/student` | [server/http.ts:1175](../server/http.ts#L1175) |
| PATCH | `/api/reports/:id/eligibility` | [server/http.ts:1236](../server/http.ts#L1236) |
| POST | `/api/upload` | [server/http.ts:1253](../server/http.ts#L1253) |
| POST | `/api/upload-url` | [server/http.ts:1257](../server/http.ts#L1257) |
| GET | `/api/audit` | [server/http.ts:1261](../server/http.ts#L1261) |
| GET | `/api/student/auth` | [server/student-routes.ts:39](../server/student-routes.ts#L39) |
| POST | `/api/student/register` | [server/student-routes.ts:50](../server/student-routes.ts#L50) |
| POST | `/api/student/register/verify` | [server/student-routes.ts:63](../server/student-routes.ts#L63) |
| POST | `/api/student/activate` | [server/student-routes.ts:71](../server/student-routes.ts#L71) |
| POST | `/api/student/login` | [server/student-routes.ts:76](../server/student-routes.ts#L76) |
| POST | `/api/student/logout` | [server/student-routes.ts:87](../server/student-routes.ts#L87) |
| POST | `/api/student/link-code` | [server/student-routes.ts:93](../server/student-routes.ts#L93) |
| PUT | `/api/student/preferences` | [server/student-routes.ts:104](../server/student-routes.ts#L104) |
| PUT | `/api/student/password` | [server/student-routes.ts:109](../server/student-routes.ts#L109) |
| GET | `/api/student/home` | [server/student-routes.ts:118](../server/student-routes.ts#L118) |
| GET | `/api/student/leaderboard/:group` | [server/student-routes.ts:119](../server/student-routes.ts#L119) |
| GET | `/api/student/library` | [server/student-routes.ts:124](../server/student-routes.ts#L124) |
| POST | `/api/student/practice` | [server/student-routes.ts:125](../server/student-routes.ts#L125) |
| POST | `/api/student/practice/join` | [server/student-routes.ts:133](../server/student-routes.ts#L133) |
| GET | `/api/student/practice/:room` | [server/student-routes.ts:139](../server/student-routes.ts#L139) |
| GET | `/api/student/practice/:room/review` | [server/student-routes.ts:142](../server/student-routes.ts#L142) |
| POST | `/api/student/practice/:room/answer` | [server/student-routes.ts:145](../server/student-routes.ts#L145) |
| POST | `/api/student/practice/:room/action` | [server/student-routes.ts:152](../server/student-routes.ts#L152) |
| POST | `/api/student/practice/:room/rematch` | [server/student-routes.ts:159](../server/student-routes.ts#L159) |
| GET | `/api/student-accounts` | [server/student-staff-routes.ts:19](../server/student-staff-routes.ts#L19) |
| PUT | `/api/student-accounts/:id/verification` | [server/student-staff-routes.ts:32](../server/student-staff-routes.ts#L32) |
| DELETE | `/api/student-accounts/:id/verification` | [server/student-staff-routes.ts:43](../server/student-staff-routes.ts#L43) |
| POST | `/api/student-accounts/:id/invitation` | [server/student-staff-routes.ts:47](../server/student-staff-routes.ts#L47) |
| POST | `/api/student-accounts/invitations` | [server/student-staff-routes.ts:55](../server/student-staff-routes.ts#L55) |
| DELETE | `/api/student-accounts/:id/invitation` | [server/student-staff-routes.ts:68](../server/student-staff-routes.ts#L68) |
| GET | `/api/guest-permissions` | [server/student-staff-routes.ts:72](../server/student-staff-routes.ts#L72) |
| PUT | `/api/guest-permissions/:quiz` | [server/student-staff-routes.ts:75](../server/student-staff-routes.ts#L75) |
| GET | `/api/public-practice` | [server/student-staff-routes.ts:80](../server/student-staff-routes.ts#L80) |
| PUT | `/api/public-practice/:quiz` | [server/student-staff-routes.ts:84](../server/student-staff-routes.ts#L84) |
| GET | `/api/practice-permissions` | [server/student-staff-routes.ts:89](../server/student-staff-routes.ts#L89) |
| PUT | `/api/practice-permissions/:quiz/:group` | [server/student-staff-routes.ts:94](../server/student-staff-routes.ts#L94) |
| GET | `/api/practice-rooms` | [server/student-staff-routes.ts:99](../server/student-staff-routes.ts#L99) |
| GET | `/api/archive` | [server/student-staff-routes.ts:105](../server/student-staff-routes.ts#L105) |
| GET | `/api/archive/:type/:id` | [server/student-staff-routes.ts:106](../server/student-staff-routes.ts#L106) |
| DELETE | `/api/archive/:type/:id` | [server/student-staff-routes.ts:109](../server/student-staff-routes.ts#L109) |
| POST | `/api/games/:room/rematch` | [server/student-staff-routes.ts:114](../server/student-staff-routes.ts#L114) |
| GET | `/api/account/capabilities` | [server/platform-routes.ts:21](../server/platform-routes.ts#L21) |
| POST | `/api/account/apply` | [server/platform-routes.ts:22](../server/platform-routes.ts#L22) |
| POST | `/api/account/verify/lecturer` | [server/platform-routes.ts:28](../server/platform-routes.ts#L28) |
| POST | `/api/account/verify/student` | [server/platform-routes.ts:33](../server/platform-routes.ts#L33) |
| POST | `/api/account/forgot/:role` | [server/platform-routes.ts:38](../server/platform-routes.ts#L38) |
| POST | `/api/account/reset/:role` | [server/platform-routes.ts:43](../server/platform-routes.ts#L43) |
| GET | `/api/platform/applications` | [server/platform-routes.ts:62](../server/platform-routes.ts#L62) |
| POST | `/api/platform/applications/review` | [server/platform-routes.ts:67](../server/platform-routes.ts#L67) |
| GET | `/api/platform/accounts/:role` | [server/platform-routes.ts:72](../server/platform-routes.ts#L72) |
| PATCH | `/api/platform/accounts/:role/:id` | [server/platform-routes.ts:82](../server/platform-routes.ts#L82) |
| GET | `/api/platform/events` | [server/platform-routes.ts:87](../server/platform-routes.ts#L87) |
| GET | `/api/load-test/metrics` | [server/index.ts:51](../server/index.ts#L51) |
| POST | `/api/load-test/reset` | [server/index.ts:52](../server/index.ts#L52) |
| GET | `/media/:id` | [server/index.ts:283](../server/index.ts#L283) |
| GET | `/{*path}` | [server/index.ts:289](../server/index.ts#L289) |

The account router handles public lifecycle requests. The platform router requires administrator membership. The staff router requires a lecturer session. Student, guest and game routes authorize against their own session and room permissions.

## Socket.IO

| Event | Source registrations |
| --- | --- |
| `answer` | `server/index.ts:264` |
| `connect` | `client/game.tsx:62` |
| `connect_error` | `client/game.tsx:67` |
| `connection` | `server/index.ts:174`, `server/index.ts:258` |
| `disconnect` | `server/index.ts:227`, `client/game.tsx:66` |
| `room:answer` | `server/index.ts:184` |
| `room:error` | `server/index.ts:131`, `client/game.tsx:71` |
| `room:integrity` | `server/index.ts:210` |
| `room:state` | `server/index.ts:153`, `client/game.tsx:72` |

Namespaces are the classroom root and `/practice`. Classroom state is viewer-specific. Practice emits change notifications and uses REST to fetch an authorized view. The server coalesces room broadcasts, batches answers and tracks presence in memory.

## Runtime database schema

The isolated SQLite database was migrated through 018. PostgreSQL uses the same recorded migrations and maps SQLite integer and binary types to BIGINT and BYTEA. PostgreSQL migration 001 adds owner course ordering and indexes quiz versions by content hash. This inventory contains schema metadata only.

| Table | Primary key | Foreign keys | Additional indexes |
| --- | --- | --- | --- |
| `account_blocks` | role, account_id | — | — |
| `account_tokens` | purpose, subject | — | account_token_expiry (expires)<br>sqlite_autoindex_account_tokens_1 (digest) unique |
| `answers` | game_id, participant_id, question_index | game_id, question_index → rounds(game_id, question_index); game_id, participant_id → participants(game_id, id) | answer_round (game_id, question_index) |
| `assignments` | id | quiz_id → quizzes(id); group_id → groups(id) | assignment_group (group_id)<br>sqlite_autoindex_assignments_2 (group_id, quiz_id, name) unique |
| `audit_logs` | id | owner → lecturers(id) | audit_owner (owner, created) |
| `auth_sessions` | token | lecturer_id → lecturers(id) | auth_expiry (expires)<br>lecturer_sessions_owner (lecturer_id) |
| `courses` | id | owner → lecturers(id) | course_owner (owner, archived) |
| `fair_play_events` | game_id, participant_id, id | game_id, participant_id → participants(game_id, id) | fair_play_room_order (game_id, observed, ordinal) |
| `games` | id | version_id → quiz_versions(id); assignment_id → assignments(id) | active_pin (pin) unique partial<br>game_assignment (assignment_id, completed)<br>game_timed (phase, deadline) |
| `groups` | id | course_id → courses(id) | group_course (course_id, archived) |
| `guest_quiz_permissions` | quiz_id | version_id → quiz_versions(id); quiz_id → quizzes(id) | — |
| `integrity_events` | id | game_id, participant_id → participants(game_id, id) | integrity_events_room_participant (game_id, participant_id, observed) |
| `integrity_reviews` | game_id, participant_id | game_id, participant_id → participants(game_id, id) | — |
| `leaderboard_shares` | group_id | group_id → groups(id) | sqlite_autoindex_leaderboard_shares_2 (token) unique |
| `lecturer_applications` | email | lecturer_id → lecturers(id) | lecturer_applications_status (status, updated) |
| `lecturers` | id | — | sqlite_autoindex_lecturers_2 (email) unique |
| `memberships` | group_id, student_id | student_id → students(id); group_id → groups(id) | membership_student (student_id, archived) |
| `migrations` | name | — | — |
| `official_rematches` | original_id | rematch_id → games(id); original_id → games(id) | sqlite_autoindex_official_rematches_2 (rematch_id) unique |
| `participant_account_sessions` | game_id, participant_id | game_id, participant_id → participants(game_id, id) | — |
| `participants` | id | linked_student_id → students(id); student_id → students(id); game_id → games(id) | participant_lookup (game_id, token_hash)<br>participants_game_student_profile (game_id, None) unique<br>sqlite_autoindex_participants_2 (game_id, student_id) unique<br>sqlite_autoindex_participants_3 (game_id, id) unique |
| `platform_account_events` | id | actor → lecturers(id) | platform_account_events_created (created) |
| `platform_admins` | lecturer_id | lecturer_id → lecturers(id) | — |
| `practice_answers` | room_id, student_id, round_index | room_id, student_id → practice_players(room_id, student_id) | — |
| `practice_permissions` | quiz_id, group_id | version_id → quiz_versions(id); group_id → groups(id); quiz_id → quizzes(id) | practice_permissions_group (group_id, quiz_id) |
| `practice_players` | room_id, student_id | student_id → student_accounts(student_id); room_id → practice_rooms(id) | practice_player_student (student_id, joined) |
| `practice_results` | room_id, student_id | room_id, student_id → practice_players(room_id, student_id) | practice_result_student (student_id, room_id) |
| `practice_rooms` | id | rematch_of → practice_rooms(id); host_id → student_accounts(student_id); version_id → quiz_versions(id); group_id → groups(id) | practice_active_pin (pin) unique partial<br>practice_room_group (group_id, created)<br>practice_room_phase (phase, deadline, expires)<br>practice_room_version (version_id)<br>sqlite_autoindex_practice_rooms_2 (rematch_of) unique |
| `public_practice_permissions` | quiz_id | version_id → quiz_versions(id); quiz_id → quizzes(id) | — |
| `question_bank` | id | course_id → courses(id); owner → lecturers(id) | question_bank_owner_updated (owner, archived, updated, id) |
| `quiz_publications` | quiz_id | course_id → courses(id); version_id → quiz_versions(id); quiz_id → quizzes(id) | — |
| `quiz_versions` | id | quiz_id → quizzes(id) | sqlite_autoindex_quiz_versions_2 (quiz_id, title, questions) unique |
| `quizzes` | id | course_id → courses(id); owner → lecturers(id) | quiz_owner (owner, status, updated) |
| `results` | game_id, participant_id | game_id, participant_id → participants(game_id, id) | sqlite_autoindex_results_2 (game_id, rank) unique |
| `rounds` | game_id, question_index | game_id → games(id) | — |
| `session_achievements` | game_id, participant_id | game_id, participant_id → results(game_id, participant_id) | — |
| `student_account_links` | student_id | owner → lecturers(id); account_id → student_accounts(student_id); student_id → students(id) | sqlite_autoindex_student_account_links_2 (owner, account_id) unique<br>student_account_links_account (account_id) |
| `student_accounts` | student_id | student_id → students(id) | sqlite_autoindex_student_accounts_2 (email) unique |
| `student_activations` | student_id | student_id → students(id) | sqlite_autoindex_student_activations_2 (digest) unique |
| `student_import_identities` | owner, external_id | student_id → students(id); owner → lecturers(id) | sqlite_autoindex_student_import_identities_1 (student_id) unique |
| `student_pending_registrations` | email | — | sqlite_autoindex_student_pending_registrations_2 (challenge) unique<br>student_pending_registrations_expiry (expires) |
| `student_sessions` | digest | student_id → student_accounts(student_id) | student_sessions_expiry (expires)<br>student_sessions_student (student_id) |
| `students` | id | owner → lecturers(id) | sqlite_autoindex_students_2 (owner, code_hash) unique<br>student_owner (owner, archived) |
| `uploads` | id | owner → lecturers(id) | uploads_owner_digest (owner, digest) unique partial |

## Forms, dialogs and controls

Locations below index JSX definitions and references. A location can render multiple times when used for each quiz, student or answer.

| Component file | Forms | Dialogs | Buttons | Navigation links |
| --- | --- | --- | --- | --- |
| [academy.tsx](../client/academy.tsx) | 97, 195, 486, 727, 823 | 96, 194, 485, 543, 726, 818 | 124, 144, 254, 318, 322, 376, 418, 535, 559, 573, 643, 683, 762, 793, 794, 849, 919, 996, 999, 1002, 1102, 1106, 1267, 1283, 1286, 1301 | 263, 301, 311, 629, 898, 900, 907, 910, 975, 991, 1016, 1023, 1264, 1270, 1395, 1507, 1524, 1562 |
| [account-entry.tsx](../client/account-entry.tsx) | 105, 156 | — | 100, 116, 154, 158, 169, 170, 174, 182, 183 | 20, 98, 99, 121, 124, 151 |
| [admin.tsx](../client/admin.tsx) | 131, 619 | — | 153, 183, 263, 286, 303, 314, 673, 695 | 101, 102, 114, 115, 158, 159, 238, 256, 273, 300, 338, 349, 368, 401, 414, 417, 439, 450, 466, 473, 496, 515, 520, 544, 576, 603, 604 |
| [ambient-motion.tsx](../client/ambient-motion.tsx) | — | — | 51 | — |
| [arena-entry.tsx](../client/arena-entry.tsx) | 151 | 38 | 30, 40, 44, 52, 54, 169, 173 | 130, 134, 135, 136, 181, 184 |
| [aurora.tsx](../client/aurora.tsx) | — | — | 77 | — |
| [awards.tsx](../client/awards.tsx) | — | 94 | 77, 107, 109, 110, 111 | — |
| [brand.tsx](../client/brand.tsx) | — | — | — | 14 |
| [editor.tsx](../client/editor.tsx) | 396, 603, 1283 | 393, 525, 1211, 1282 | 229, 240, 252, 259, 278, 499, 549, 556, 651, 826, 830, 834, 839, 849, 852, 855, 858, 862, 903, 919, 931, 939, 947, 955, 979, 1027, 1042, 1186, 1252, 1346, 1358, 1381 | 113, 192, 223, 235, 274, 505, 658, 811, 1344 |
| [game.tsx](../client/game.tsx) | — | — | 271, 359, 611, 813, 825, 893, 904, 905, 931, 967, 974, 1004, 1012, 1023, 1031, 1042, 1053, 1062, 1107, 1110 | 575, 883, 952, 955, 958, 961, 978, 993, 1000 |
| [guest-entry.tsx](../client/guest-entry.tsx) | — | — | 18 | 41 |
| [guest.tsx](../client/guest.tsx) | 130, 186 | — | 50, 61, 135, 151, 165, 167, 214, 269, 286, 292 | 38, 42, 43, 44, 59, 60, 82, 102, 126, 147, 152, 155, 183, 248, 255, 290, 291 |
| [integrity.tsx](../client/integrity.tsx) | 226 | — | 240 | 177 |
| [interactive.tsx](../client/interactive.tsx) | 208 | — | 49, 52, 72, 76, 104, 109, 144, 146, 216, 236, 248, 263 | — |
| [leaderboard-share.tsx](../client/leaderboard-share.tsx) | — | 54 | 19, 59, 62, 66, 76, 87, 88 | 74, 75 |
| [main.tsx](../client/main.tsx) | — | — | — | 141 |
| [practice-question.tsx](../client/practice-question.tsx) | — | — | 49, 58 | — |
| [practice-room.tsx](../client/practice-room.tsx) | — | — | 93, 94, 102, 105, 125, 131 | 74, 79, 129, 132, 134, 135, 150 |
| [question-analytics.tsx](../client/question-analytics.tsx) | 54 | — | 71, 72, 86, 112, 117, 119 | 108, 132 |
| [question-bank.tsx](../client/question-bank.tsx) | 52, 127, 150, 195 | 123, 126, 148, 194 | 49, 50, 62, 67, 68, 71, 96, 97, 98, 100, 109, 111, 145, 163, 228, 232, 247, 248 | 149, 166 |
| [quiz-publication.tsx](../client/quiz-publication.tsx) | 154 | 128 | 142, 151, 176, 178, 179 | — |
| [ranking.tsx](../client/ranking.tsx) | — | — | 67, 68 | — |
| [reports.tsx](../client/reports.tsx) | 210, 463, 538 | 209, 456, 537 | 119, 122, 202, 224, 287, 328, 489, 575, 582 | 55, 191, 198, 199, 203, 322 |
| [student-staff.tsx](../client/student-staff.tsx) | 74, 87, 117, 164 | 73, 85, 114, 290 | 52, 60, 66, 69, 82, 101, 102, 106, 128, 198, 204, 211, 225, 227, 239, 282, 284, 295, 322 | 350 |
| [student.tsx](../client/student.tsx) | 112, 371, 477 | 338 | 84, 93, 106, 132, 139, 140, 143, 161, 300, 305, 331, 332, 344, 354, 355, 384, 428, 429, 468, 494 | 89, 145, 148, 149, 151, 152, 154, 168, 192, 193, 214, 242, 245, 297 |
| [ui.tsx](../client/ui.tsx) | — | 134 | 145, 207, 214, 251 | 84, 228 |

## Background work

- Game ticks recover elapsed deadlines from stored phase and timing data. Room broadcasts coalesce and wait for the database queue.
- Guest session and run expiry is bounded in memory. Relay, official leaderboard, report and publication data remains in SQLite or PostgreSQL.
- Verification and reset delivery use the configured provider. Recovery uses a bounded server-side delivery count. Preview email is written to a private local outbox.
- Canvas and CSS animation lifecycle follows viewport visibility, page visibility and reduced-motion preferences. Relevant controls remain available while animations pause.

## Role and feature map

| Role | Surfaces | Requirements |
| --- | --- | --- |
| Guest | Guest Workspace, explicitly public quizzes, eligible PIN/QR join and temporary practice | Anonymous cookie, approved publication or room admission |
| Student | Portal, profile, group results, practice, private rooms and verified live join | Role-specific session, allowed catalog or room, roster linkage for official scoring |
| Lecturer | Workspace, courses, groups, roster/import, quizzes, publication, rooms, reports and media | Role-specific session and workspace ownership |
| Platform administrator | Lecturer applications, account status and account activity | Active lecturer session and explicit operator-provisioned membership |

See the [system audit](SYSTEM_AUDIT_2026-12.md) for findings, testing and release limitations.
