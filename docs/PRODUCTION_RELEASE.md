# Auriqade manual release and recovery

This runbook applies **after the owner approves production work**. The visual release and infrastructure names are independent. Deploying the Auriqade UI against the existing infrastructure is the lowest-risk first release. Keep the deployment site reachable at its original hostname while older room and leaderboard links are still in circulation.

## 1. Record the live release

1. In the existing Render service, record its service ID, region, plan, repository, deploy branch, deployed commit, build/start commands, environment variable names, and verified hostname. Keep connection values in the provider or a password manager.
2. Set auto-deploy to Off before changing a linked branch or repository. Verify whether the service is controlled by a Blueprint. The checked-in Blueprint still names `quizarena`, uses Free in Ohio, and sets `autoDeploy: false`.
3. Verify that the production origin, current Neon branch, database `quizarena`, and schema `quizarena_app` match the expected service. Capture fresh aggregate counts for users, rosters, quizzes, versions, games, answers, results, awards, uploads, and shared boards in a read-only transaction. Record the existing migration ledger. The November 30 audit is a historical reference.
4. Save the currently deployed commit as a local tag after verifying it. Keep the existing `pre-auriqade-rebrand-stable` rollback tag and historical version tags. The actual Render commit may be different.

## 2. Verify backup and isolated restore first

Configure libpq service entries in `~/.pg_service.conf` for `quizarena_prod` and `quizarena_restore` using their respective **direct** Neon endpoints. Give the restore target a separate endpoint/database and a clearly different name. Set `sslmode=verify-full` and keep passwords in a separate password file or password manager. Set both private files to mode `0600`. Confirm the host and database independently in Neon. The restore target must be empty and distinct from production.

Use client tools at least as new as the production PostgreSQL server. From a private local shell:

```bash
umask 077
mkdir -p ~/auriqade-recovery
backup="$HOME/auriqade-recovery/quizarena-$(date -u +%Y%m%dT%H%M%SZ).dump"
PGOPTIONS='-c default_transaction_read_only=on' pg_dump   --dbname='service=quizarena_prod' --format=custom --file="$backup"
pg_restore --list "$backup" > "$backup.contents"
shasum -a 256 "$backup" > "$backup.sha256"
```

Store the dump with restricted permissions and an encrypted copy. Verify its checksum before recovery. First query the **restore** service to confirm its database and that the application schema has no tables. Compare its endpoint and current database with the intended isolated target. Then restore and validate:

```bash
psql 'service=quizarena_restore' -X -v ON_ERROR_STOP=1 -c 'SELECT current_database()'
psql 'service=quizarena_restore' -X -v ON_ERROR_STOP=1   -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'quizarena_app'"
pg_restore --dbname='service=quizarena_restore'   --exit-on-error --single-transaction --no-owner --no-privileges "$backup"
```

Compare schema keys, indexes, migration filenames, aggregates, frozen quiz content and media. Start the approved build with **only** the restore connection and a private test origin. Verify authorized lecturer login, historical report and cumulative standings privately. Confirm that the restore roles' permissions support this validation. Keep the restore rehearsal separate from production credentials and traffic. The local rebrand stage did not take a production dump. [Neon dump and restore](https://neon.com/docs/import/migrate-from-postgres)

## 3. Prepare GitHub and the exact build

The inspected remote is `origin`, currently `github.com/HovhannesMin/auriqade.git`. GitHub redirects the former repository URL. Render integration must be verified in the active workspace. The tracking ref was `origin/main`. Confirm that `main` is the actual Render deployment branch before following these commands. Compare new commits before merging.

```bash
git status --short --branch
git fetch origin
git log --oneline --left-right origin/main...feature/auriqade-aurora-rebrand
git diff --stat origin/main...feature/auriqade-aurora-rebrand
git switch main
git pull --ff-only origin main
git merge --ff-only feature/auriqade-aurora-rebrand
git rev-parse HEAD
```

The final hash must match the approved local checkpoint. If fast-forward fails, inspect the divergence and validate the resulting merge in an isolated rehearsal. Before an approved push, review the files to ensure databases, screenshots, backups and local env files are ignored. Then `git push origin main` and manually select the exact commit in Render.

An approved GitHub rename uses the existing repository's Settings. Change its name to `auriqade`, then update the existing remote using the exact URL shown by GitHub, such as `git remote set-url origin https://github.com/HovhannesMin/auriqade.git`. Check the old redirect and verify that Render can still fetch the deployment branch. Preserve the original repository name from reuse while links depend on it. Keep the local checkout folder until separately approved. [GitHub rename behavior](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository)

## 4. Coordinate provider changes

1. Schedule a maintenance window. Confirm that no classroom quiz is active and prevent new traffic and background writers from connecting. Coordinate the pause using the available service controls on the current plan.
2. If database naming is explicitly approved, use Neon's [Update database](https://neon.com/docs/reference/api/branches/update-project-branch-database) operation on the **existing** production branch and database, with the database name field set to `auriqade`. Confirm the target name is free. Preserve the project, branch, owner role, objects, and `quizarena_app` schema. If the operation is unavailable or fails, keep the old name and resolve the blocker before applying dependent settings.
3. Regenerate the direct and pooled connection strings for the renamed database in Neon. Update secret consumers securely, including the active Render direct URL, any stored pooled URL, private backup service definitions and authorized operational tooling. Keep the existing schema variable. A read-only probe must confirm the expected name, schema and aggregates before opening traffic.
4. Rename the **existing** Render service label only if separately approved. A display-name change does not establish availability of `auriqade.onrender.com`. Confirm the actual hostname in Render before changing any application origin or QR links. For a custom domain, use a domain already selected and controlled by the owner, verify DNS in Render, and wait for TLS to be active. Keep the old host and all route parameters intact where supported. If old-host forwarding is configured, test the exact paths and query strings and verify cookie/origin behavior. Browser login cookies are host-scoped. [Render service updates](https://render.com/docs/cli-reference) · [Render custom domains](https://render.com/docs/custom-domains)
5. Keep one instance and the current plan. The build is `npm ci --include=dev && npm run build`; start is `npm start`; health check is `/api/health`. Set `PUBLIC_ORIGIN` only to the verified HTTPS origin when overriding Render's external URL. Check any existing `JOIN_ORIGIN` override. Select the approved exact commit through Manual Deploy, with automatic deployment still off.

## 5. Verify and roll back independently

Check build and startup logs, health, HTTPS, client assets and social metadata. Verify a regular lecturer login, existing quizzes, groups, students, media and historical scores. Open a controlled fictional or authorized classroom session, scan a QR as a student, submit/reveal/finish, and check persisted reports and cumulative rankings. Check an existing shared leaderboard link without exposing the token. Monitor Render CPU, memory, disconnects and errors, plus Neon connection and compute metrics. Compare records against the pre-change snapshot while accounting for smoke-test records.

- **Code:** Use Render's manual deploy or rollback to the previously recorded release. Confirm its schema compatibility first. The visual release adds no migrations.
- **Database name:** Quiesce writers, then reverse the same Neon rename on the existing database. Coordinate all direct and pooled secret consumers. Confirm the expected name and aggregates read-only before resuming.
- **Host and configuration:** Restore the prior service settings and verified origin. Restore earlier DNS only after confirming its target and TLS. An older code release accepts either database name when its configured direct URL and schema are correct.
- **Data recovery:** Use the verified backup only when actual data loss or corruption requires recovery, and test the recovery separately first. A visual rollback requires no content restore.

## Name clearance before public release

A public exact-name search is preliminary. Complete exact, similar-spelling, phonetic, and logo checks for the intended education/software markets using [WIPO](https://www.wipo.int/en/web/global-brand-database), [Armenian registers](https://www.wipo.int/en/web/country-profiles/AM), and [EUIPO TMview](https://www.tmdn.org/tmview/). Check the owner-selected name against the relevant domain registry and Render settings. Resolve any material issue before release. A public DNS result does not reserve a domain or username.

### Optional local folder rename

After separate approval, stop the preview and test processes and close editor windows using the old path. From the parent directory, verify that `Auriqade` does not already exist, then run `mv -n QuizArena Auriqade`. Reopen the new folder and check `git status --short --branch`, `git remote -v`, and that the original database and backup files are present. Update bookmarks and any private service/tooling configuration that uses an absolute path. Relative preview paths follow the moved checkout.
