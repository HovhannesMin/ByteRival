# Deploy QuizArena

The shipped server runs on a single Node process with SQLite on a persistent local volume. A single instance keeps Socket.IO room presence and rate limits consistent and serves every classroom over the same HTTPS origin. Use real, private files for classroom data. A deployment using PostgreSQL is a separate engineering step described below.

## Run the production build

1. Use an approved Node.js 24+ host with WebSocket support and a persistent disk. Put the checkout and database in a working directory accessible to a dedicated service account.
2. Run `npm ci` and `npm run build`.
3. Set the environment variables below. Use an independently generated initial setup token, stored in the host’s secret configuration.
4. Run `npm run db:migrate`, then `npm start` under a process supervisor. The process working directory must contain `migrations/` and `dist/`.
5. Reverse proxy the app to an HTTPS hostname. The proxy must retain the original `Host` header and pass HTTP/1.1 upgrades. If the reverse proxy is off-host, update the Express trust policy for the topology before relying on per-client IP limits.
6. Visit the HTTPS origin and create the first lecturer account. Remove the setup token from the environment after account creation. Use a fresh production database and run a practice session before using a real roster.
7. Configure encrypted, off-host backups with a restore drill. Persist the SQLite database and private uploads together, since uploads are database records in this version.

| Variable | Example | Role |
|---|---|---|
| `PUBLIC_ORIGIN` | `https://quiz.example.edu` | Exact HTTPS origin used for CSRF, WebSocket validation and join links. Omit the trailing slash. |
| `BIND_HOST` | `127.0.0.1` | Backend bind address if the reverse proxy is on the same host |
| `PORT` | `3001` | Backend upstream port |
| `DATABASE_PATH` | `/var/lib/quizarena/quizarena.sqlite` | Persistent database file |
| `SETUP_TOKEN` | A long, random secret | Required for production account setup until the lecturer exists |
| `JOIN_ORIGIN` | `https://quiz.example.edu` | Optional public join origin. Usually use `PUBLIC_ORIGIN`. |

For example, a Caddy reverse proxy can use:

```caddyfile
quiz.example.edu {
    reverse_proxy 127.0.0.1:3001
}
```

The app uses Secure cookies in production. The proxy or host needs a valid TLS certificate. The production UI serves prebuilt assets, without the Vite development service.

## PostgreSQL migration path

The shipped database module uses SQLite’s synchronous transactions. PostgreSQL support is specified here as a port with behavioral acceptance criteria.

1. Implement an asynchronous repository using a PostgreSQL connection pool and numbered bind arguments. Execute each `transaction` on one checked-out connection. Replace `BEGIN IMMEDIATE` with row locks on game records for answer acceptance, timing transitions and finalization. Lock first, then read the game phase and DB-server time before issuing writes.
2. Port the schema in `migrations/` to PostgreSQL migrations. Use `BIGINT` for epoch milliseconds, `BOOLEAN` for flags, `BYTEA` for uploads, and `TEXT` IDs to retain seeded and existing IDs. Preserve composite participant/round foreign keys, unique result and attempt constraints, and the partial active-PIN index. In PostgreSQL, retry PIN conflicts through a savepoint or a new transaction. Review SQLite-specific scalar `max`, `rowid`, and boolean filters.
3. Before changing the live system, test migration on a verified backup. Freeze writes, start with a clean PostgreSQL schema, and import records in dependency order from lecturers through answers, results, uploads, and audit records. Preserve exact quiz-version strings and IDs. Revoke previous browser sessions and cancel unfinished rooms at cutover.
4. Compare source and destination row counts plus reports, question snapshots, group dates, and group leaderboard totals for sampled assignments. Run the same five-player browser workflow and tests for concurrent deadlines, group isolation, idempotent finalization, binary media, and restart recovery. Retain the old SQLite backup until the cutover is verified.
5. Add a Socket.IO adapter and shared throttling if deploying multiple app instances. Assign game timer ownership through a database claim and carry out load and failover tests before scaling vertically or horizontally. Remote students can already join one HTTPS instance without this multi-instance work.
