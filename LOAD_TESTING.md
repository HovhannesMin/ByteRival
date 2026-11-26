# QuizArena multiplayer load tests

Run this only against a dedicated staging deployment. Each tier creates a fictional lecturer, group, roster, and ranked quiz. The runner sends one bounded join wave and ten answer bursts, rejects duplicate submissions, reconnects ten percent of the students before and after answering, and verifies every answer and result in PostgreSQL. It also checks the revealed answer counts, player and host leaderboards, and cumulative scores.

## Staging

Create a schema-only Neon branch with a separate compute, preferably with an expiration time. Create an empty database named `quizarena_loadtest` on that branch. Use its direct connection string and an isolated schema named `qa_load_` followed by 12 lowercase hexadecimal characters. Use a fresh random `QA_LOAD_KEY` of at least 32 characters. Keep these values in staging service environment variables and an ignored local file for the runner.

To qualify Render Free, run one separate Render Free Node service in the same region as Neon, using the production revision under test. Use the regular production build and start commands, plus the staging database, schema and key. The load key protects every HTTP request and WebSocket handshake, so Render's unauthenticated health probe should use its default TCP check for this staging service. The production deployment has no load test routes unless its staging settings are configured. A schema with the `qa_load_` prefix requires the load key.

For a local capacity estimate, run the production build with a 0.1 CPU quota and a 512 MiB memory limit. On a Linux host with Docker, use `--cpus=0.1 --memory=512m` for the app container. Keep the load generator outside this quota. Check the result separately on Render because a local runner cannot reproduce Render networking, service restarts, or process scheduling.

The server requires these settings:

| Variable | Staging value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL_UNPOOLED` | Direct URL for the temporary Neon `quizarena_loadtest` database |
| `PG_SCHEMA` | Dedicated `qa_load_` schema |
| `QA_LOAD_KEY` | Private shared key |
| `PUBLIC_ORIGIN` | Exact HTTPS staging origin, or use Render's `RENDER_EXTERNAL_URL` |

Use the same database credentials, schema, and key in the runner file. Set `QA_LOAD_TARGET` to the exact staging HTTPS URL. Loopback HTTP is also supported for local tests. For loopback, set the same HTTPS `PUBLIC_ORIGIN` value as the server. Use `NODE_ENV=production` or `DATABASE_BACKEND=postgres` on the runner. Start the server before running:

```sh
node --env-file=data/load/staging.env --import tsx scripts/load-room.ts | tee data/load/result.ndjson
```

The default sequence is 10, 25, 50, 75, and 100 students. Use `QA_LOAD_TIERS=50` to repeat the minimum class size independently. The runner aborts before seeding or joining if the authenticated staging endpoint doesn't match the selected schema. Between tiers it allows the shared-IP limiter to recover. Remove the staging service and expire the temporary branch after verification. Keep the live Render URL and classroom database out of the test configuration.

## Interpreting the results

- Each measured tier has ten questions, zero unexpected disconnects, zero failed requests, ten rejected duplicates, and all expected answers and final scores verified. Reconnects should recover the same player and answer state.
- The latency gate requires answer acknowledgments at or under 1,000 ms p95 and 2,000 ms p99, all joins within 15 seconds, and reconnects within 5 seconds. The maximum spread of server receipt times for a simultaneous burst must stay within 250 ms. The runner prints a separate data audit flag and returns a nonzero status if any tier fails the full gate.
- The server measures process CPU time, sampled peak RSS, database round-trip time, time waiting in the database queue, event loop delay, and emitted state packets. Acknowledgment latency includes the client link and transaction commit. Speed scoring uses server ingress time rather than the later commit time. The receipt-spread measurement includes client dispatch and network jitter.
- Compare the expected score and ranking against saved results and the report, not just the socket acknowledgment. A room can finish with correct results yet miss the responsiveness gate. Report both findings.

## Local V1.1 verification

`npm run test:load:local` starts a guarded loopback app with a disposable SQLite file and no Neon connection, runs 50 clients by default, then shuts the app down. It writes `data/load/v11-50.ndjson`. The trial checks 500 accepted answers, 50 final results, matching saved achievements, duplicate rejections, reconnect state and the cumulative board. The test does not represent Render or remote database latency.

The V1.1 trial passed with no failed requests or unexpected disconnects. Answer acknowledgments were 21 ms p95 and 22 ms p99. All ten intentional reconnects recovered the same player state. The instrumented server peaked at about 149 MiB RSS and averaged 1.4% of one local CPU core over the trial. SQLite statement latency was 0.25 ms p95.
