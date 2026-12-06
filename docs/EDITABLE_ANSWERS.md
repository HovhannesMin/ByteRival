# Editable answers and guest room admission

## Run the isolated preview

Use Node 24 or newer from the repository.

```sh
BYTERIVAL_EDITABLE_PREVIEW=1 QA_AUTH_API_PORT=54681 QA_AUTH_WEB_PORT=54683 npm run preview:authentication
```

The launcher creates a separate SQLite database with a fictional quiz and prints the lecturer room and guest PIN link. Sign in locally as `owner@byterival-preview.invalid` with the fictional preview password `ByteRival-local-review-2026`. Open the guest link in a separate browser window, choose a nickname and start the game from the lecturer tab.

Enable **Public Guest Access** on a published quiz before enabling **Allow guests with the PIN or QR link** for an unranked room. A verified classroom keeps its account and membership requirements. Guest participants do not add roster records or earn academic points.

An isolated run at the rollback checkpoint reproduced two failures for the same guest-enabled PIN. A clean guest received HTTP 200. A stale Guest Workspace cookie received HTTP 401. A valid student session outside the room's group received HTTP 403 when the page selected the student account. The revised PIN form checks room admission and presents **Continue as Guest** for an eligible room. The join and Socket.IO handlers continue to verify the room and participant.

## Scoring and recovery

New rooms use the latest answer accepted before the server closes the question. The lecturer can pause, resume or reveal a live question. Reordering the same Multiple Correct selections or changing only ignored typing details preserves the previous response timestamp. If an edit misses the deadline, the prior accepted answer stands.

With three correct choices and one incorrect choice, selecting one correct option earns about 333 of 1,000 points and two earn about 667. Selecting the incorrect option as well cancels that credit in this example. In Speed Based mode, the fraction multiplies the full score at the final meaningful response time before rounding. The correct-answer count requires full correctness.

Migration 019 is additive. Existing rooms keep their original answer policy and historical results. Official and registered practice drafts survive a process restart. Guest solo practice remains in memory and ends when the server restarts. Returning to an eligible live guest room uses the room cookie.

The previous code is recorded at `pre-editable-answers-stable`. A later rollback should drain any policy 2 rooms before running the older application, since the older code cannot process their saved drafts. Before applying this release in production, back up Neon and verify the backup in an isolated recovery database.

## Isolated load checks

Run the SQLite trial with `bash scripts/load-editable.sh`. For PostgreSQL, set `QA_TEST_POSTGRES=1` and point the direct connection at a local database named `quizarena_loadtest`. The harness requires loopback and a matching isolated schema. It records answer and join latency, query and write counts, queue time, CPU, memory, Socket.IO state traffic and persisted scores in the ignored `data/load` directory.

The 47 automated tests and eight existing browser workflows passed on both SQLite and local PostgreSQL. The new browser workflow passed with Android Chrome device settings on both databases and with the iPhone WebKit profile on SQLite. It covers expired and invalid cookies, unverified and signed-in students, PIN and QR links, retries, offline editing, restart recovery, restricted rooms and guest result isolation.

### Local PostgreSQL results

| Scenario | Finalized answers | Join p95 | Edit acknowledgment p95 | DB calls / writes | DB queue p95 | Socket.IO state packets | Mean CPU / peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Official, 5 participants | 50 | 24 ms | 24 ms | 1,370 / 126 | 4.6 ms | 312 | 1.7% / 152 MiB |
| Official, 50 participants | 500 | 35 ms | 28 ms | 1,379 / 128 | 8.6 ms | 2,652 | 2.1% / 177 MiB |
| Public, 50 guests | 500 | 65 ms | 26 ms | 1,447 / 129 | 22.3 ms | 2,652 | 2.5% / 142 MiB |
| Public, 60 guests | 600 | 63 ms | 25 ms | 1,455 / 129 | 24.7 ms | 3,172 | 2.2% / 148 MiB |
| Two public rooms, 25 guests each | 150 | 61 ms | 29 ms | 923 / 87 | 33.1 ms | 884 | 2.4% / 153 MiB |

CPU is measured against one local core. The concurrent row uses the slower room's latency. SQLite passed the same trials and had 22 ms p95 edits or better. Both engines recorded zero unexpected disconnects and verified the final selections, points, ranking order and cumulative official credit. All deliberate late revisions were rejected. The largest spread between final edit arrival timestamps in the synchronized bursts was 2 ms.

These results describe local test infrastructure. The deployed service's capacity requires a separate staging trial with its hosting limits and Neon network latency.
