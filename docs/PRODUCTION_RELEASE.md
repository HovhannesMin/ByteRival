# ByteRival production release and recovery

Production uses the private [ByteRival repository](https://github.com/HovhannesMin/ByteRival) on `main`, the [ByteRival Render Free service](https://byterival.onrender.com) in Ohio, and the existing Neon production branch. Its database is `byterival` and schema `byterival_app`. Keep automatic deploys off.

For the authentication platform and migration 018, see the [Armenian setup and deployment instructions](AUTHENTICATION_GUIDE_HY.md). For editable answers and migration 019, see the [editable answer release guide](EDITABLE_ANSWERS.md). The 2026-12-06 release deployed `3213f5a0117c10df5421b81fa97c2847f8c984d2`. The prior live build was `04a2bc1146baac9cfaa061ffa6c30367c67e6a21`.

## Before each release

1. Record the live Render commit, branch, service settings and environment variable names. Record the Neon database, schema and migration ledger. Verify that no quiz is active before maintenance.
2. Use a PostgreSQL client at least as recent as the server. Configure `byterival_prod` in the private libpq service file to use the direct production endpoint with `sslmode=verify-full`. Configure `byterival_restore` for an empty, separate recovery database. Keep service credentials in your private password file or password manager. Restrict both local configuration files to mode `0600`.
3. Back up production and restore into the separate recovery database. First verify the restore host and database against the intended recovery target. Never use production as a restore destination.

```bash
umask 077
recovery_dir="$HOME/byterival-recovery"
mkdir -p "$recovery_dir"
backup="$recovery_dir/byterival-$(date -u +%Y%m%dT%H%M%SZ).dump"
PGOPTIONS='-c default_transaction_read_only=on' pg_dump \
  --dbname='service=byterival_prod' --format=custom --file="$backup"
shasum -a 256 "$backup" > "$backup.sha256"
shasum -a 256 -c "$backup.sha256"
psql 'service=byterival_restore' -X -v ON_ERROR_STOP=1 -c 'SELECT current_database()'
psql 'service=byterival_restore' -X -v ON_ERROR_STOP=1 \
  -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'byterival_app'"
pg_restore --dbname='service=byterival_restore' \
  --exit-on-error --single-transaction --no-owner --no-privileges "$backup"
```

Check restored table and row counts, keys, indexes, migration history and row fingerprints. Privately verify historical reports and cumulative standings. Keep another encrypted copy of the verified backup. The dump includes uploaded media and must stay private.

## Database and email configuration for the beta candidate

On the isolated recovery database, apply and verify all pending migrations before switching the app to limited runtime credentials. Complete the same checks on production only when the owner authorizes the release.

- Use a separate migration owner for schema changes and `npm run db:migrate`. Verify the intended database and schema before running the command. Keep this credential out of Render.
- Give the runtime role schema USAGE, table DML required by the app, and sequence USAGE where used. Grant SELECT only on the migration ledger. Verify that CREATE on the schema, table TRUNCATE and TRIGGER, and role creation are denied. Repeat grant checks after every migration. Keep read-only audit credentials separate.
- Configure `DATABASE_URL_UNPOOLED` in Render with the dedicated runtime role and set `DATABASE_VERIFY_SCHEMA=1` after the owner has applied the migrations. Startup checks the ledger and validates the database without applying DDL.
- Set `ACCOUNT_EMAIL_QUEUE_KEY` privately in Render to enable the encrypted authentication email queue. Use an independent, randomly generated 32-byte key encoded as 64 hexadecimal characters. Keep it stable across restarts. Let pending jobs drain or expire before replacing it.
- Verify registered user login, resend behavior, and an authorized inbox verification link before enabling broader registration. An interrupted send with an unknown provider outcome needs an explicit resend from the user.

## Deploy the exact verified commit

```bash
git status --short --branch
git fetch origin
git switch main
git pull --ff-only origin main
git merge --ff-only <tested-branch>
npm run build
git rev-parse HEAD
git push origin main
```

Select the exact verified SHA in Render's **Manual Deploy**. The default startup applies pending migrations after checking that the database and schema already contain the classroom tables and migration ledger. With the beta candidate in verify-only mode, run migrations separately before deploying. Run a rehearsal on the recovered copy before deployment. For student self-registration, set the chosen email provider's credentials privately in Render. Verify inbox delivery from the live runtime before enabling public registration. See the [Gmail release guide](GMAIL_EMAIL_HY.md) for the HTTPS Gmail adapter and its separate OAuth startup check.

Verify `/api/health`, join and QR links, HTTPS, lecturer sign-in, mobile layout, the Socket.IO connection, and cumulative rankings. Verify the Auriqade redirect preserves the path and query. The older QuizArena service remains suspended by its owner. Browser login cookies are bound to the hostname, so users can sign in again at the new address.

## Roll back

For the 2026-12-06 release, the prior production build is `04a2bc1146baac9cfaa061ffa6c30367c67e6a21`. Migrations 018 and 019 are additive. Let any new editable-answer rooms finish before rolling back because the prior build cannot finalize their drafts. For the older ByteRival rebrand release, the prior commit is `c46437f914f360e65f069ad4b986b1ac3c1f9207` (tag `pre-byterival-production`). After maintenance and confirmation that no classroom is active, use Render to redeploy that exact commit with `DATABASE_BACKEND=postgres`, the direct URL for the current database, and the current `PG_SCHEMA`. Verify the health endpoint and an authorized lecturer sign-in before reopening. Leave the added tables in place. If a naming change failed midway, stop new database connections and reverse only the completed identifier changes on the same database, then restore the matching private settings and redeploy the prior build. No data restore is needed for a naming rollback.

## Compatibility identifiers

Historic migration files and Git refs preserve their original names. Browser auth cookies and storage retain their keys. A saved `auriqade.theme` is read as a fallback. Legacy SQLite names stay readable and original preview files are retained. The independent learner's workspace, course and group IDs use their original values to preserve links. The isolated load harness expects `quizarena_loadtest`. The older Auriqade web links redirect to ByteRival. The historic QuizArena address is reserved by the suspended service. Keep media, backups, local environment files, private PostgreSQL service entries and student data out of Git.
