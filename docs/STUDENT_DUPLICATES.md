# Student duplicate maintenance

## Read-only investigation

Run the report against an isolated copy first. The command needs migration 011's identity tables to classify account and import dependencies. For Neon, select the dedicated schema and direct connection privately. A read-only role with SELECT on the listed tables is sufficient. The report opens a repeatable-read read-only PostgreSQL transaction. SQLite uses a read-only connection.

```sh
umask 077
QA_DUPLICATE_SQLITE_FILE=/absolute/path/to/isolated.sqlite npm run students:duplicates -- report OWNER_ID /private/path/duplicate-report.json
```

For an approved PostgreSQL investigation, omit `QA_DUPLICATE_SQLITE_FILE`, supply the direct `DATABASE_URL_UNPOOLED` privately, and set `PG_SCHEMA=quizarena_app`. The target report must be new and outside the checkout. It lists opaque IDs, group memberships, activity references, and creation times. Treat it as private. A shared normalized name is a review candidate. Obtain independent evidence before calling a record redundant. An unrelated account, independent membership, classroom participant or linked participant, external identifier, or activation protects the record.

## Approved exact-ID cleanup

Take a fresh backup with the direct connection, verify the checksum and restore it to a separate database, and record before totals. Obtain separate approval for the canonical and redundant IDs. Test the exact plan on the recovery copy first. Keep both the plan and backup outside Git with mode 0600.

The private plan contains `target` with `database` and `schema`, `owner`, absolute `backup` path, lowercase hex `sha256`, `restoreVerified: true`, and a `pairs` array. Each pair contains `canonical`, `redundant`, and a short internal `evidence` reference. Avoid personal information in the evidence text. For SQLite use the canonical absolute database filename and schema `main`. For PostgreSQL set `DATABASE_BACKEND=postgres` and supply the private direct connection and target schema.

```sh
npm run students:duplicates -- apply /private/path/approved.json --confirm-reviewed-ids
```

The transaction rechecks the chosen owner, IDs, normalized names, dependent records and memberships. It deletes only redundant memberships covered by the canonical roster record and the approved empty record. It records the operation in the audit table. Any changed dependency aborts the whole plan. Compare rankings and record counts after cleanup. If needed, recover the approved empty rows and membership rows from the isolated restore during a maintenance window. Keep all activity created after the backup.
