# Deploy ByteRival on Render Free

ByteRival runs as a single Node web service. It serves the React frontend, REST API, and Socket.IO from one HTTPS origin. Neon stores quiz history, scores, and uploaded images.

The live Free service is [ByteRival](https://byterival.onrender.com), linked to `HovhannesMin/ByteRival` on `main` with automatic deploys off. Use that service for future releases. The Auriqade address forwards browser links to ByteRival. The older QuizArena service is suspended in Render. Follow the [release and rollback runbook](docs/PRODUCTION_RELEASE.md) for production changes.

## Prepare the database and lecturer login

The existing Neon project contains the `byterival` database and the `byterival_app` schema. The SQLite snapshot was imported and verified against the source. Use the **direct** Neon connection string for the `byterival` database. In the Neon dashboard, select the existing project's production branch, choose database `byterival`, and turn off connection pooling in the Connect dialog. Copy the URL directly to Render's environment settings.

The snapshot contains a demo lecturer. Create a regular lecturer against the imported schema before using the public site. Run this from your local checkout, which loads the private connection from `.env.local`:

```sh
DATABASE_BACKEND=postgres PG_SCHEMA=byterival_app npm run lecturer:create -- you@example.com "Your Name"
```

Save the generated password privately. The new lecturer gets a separate workspace. Imported demo data remains under the demo owner, and demo login is disabled in production.

Commit source to a private GitHub repository that you authorize Render to read. Keep `.env.local`, `.neon`, database files, and backups out of Git.

## Create a separate web service for a new installation

Register or sign in at [Render](https://dashboard.render.com/). Select **New → Web Service**, connect GitHub, and select the repository and branch with the verified checkpoint. Use these settings:

| Render field | Value |
| --- | --- |
| Name | `byterival`, or an available variant |
| Runtime | Node |
| Region | Ohio, near the existing Neon database |
| Instance type | Free |
| Root directory | Leave blank |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Health check path | `/api/health` |
| Auto deploy | Off, to review each deployment |

Under **Environment Variables**, enter:

| Key | Value |
| --- | --- |
| `NODE_VERSION` | `24.22.1` |
| `NODE_ENV` | `production` |
| `DATABASE_BACKEND` | `postgres` |
| `DATABASE_URL_UNPOOLED` | The private **direct** Neon URL for `byterival` |
| `PG_SCHEMA` | `byterival_app` |
| `BREVO_API_KEY` | Private Brevo transactional API key |
| `VERIFICATION_EMAIL_FROM` | Verified sender address with Brevo |

As an alternative to the manual form, use **New → Blueprint** and select the repository. The included `render.yaml` prompts for the Neon URL and schema.

Render supplies `PORT` and the HTTPS origin through `RENDER_EXTERNAL_URL`. ByteRival binds to `0.0.0.0`, applies required schema migrations, and starts serving traffic. Set `PUBLIC_ORIGIN` only if using a custom HTTPS domain, with no trailing slash.

Gmail API supports HTTPS delivery from the existing Render service using a dedicated Gmail account. See the [Armenian Gmail guide](docs/GMAIL_EMAIL_HY.md) for OAuth enrollment, private values, and release checks. New student accounts require email verification. Existing users keep access when email delivery is unavailable. For the authentication release, configure the verified sender and leave both registration flags off until the owner approves them. The [Armenian authentication guide](docs/AUTHENTICATION_GUIDE_HY.md) documents Brevo, Resend, feature flags and the release checks.

## Open and verify the public URL

After you deploy, open the HTTPS address shown at the top of the Render service page. Check `/api/health` for `{"ok":true}`, sign in as the regular lecturer, publish and host a quiz, then open its PIN or QR link on a phone with a separate internet connection. Complete the quiz and confirm that results remain visible after a service restart. Share the service URL with students once these checks pass.

Render Free sleeps after 15 minutes without inbound traffic and can take about a minute to wake. Open the site before class and wait for it to load. Render may also restart the process. Game records and uploaded images live in Neon and survive those restarts. Socket.IO reconnects and fetches the current room state. Keep a single service instance so connected-player presence remains consistent. See [Render Free limits](https://render.com/docs/free) and [Render web services](https://render.com/docs/web-services).

Use a separate service and Neon branch to qualify classroom capacity. The fixtures, safety checks, and metrics are in [the load test guide](LOAD_TESTING.md).

## Local development and recovery

`npm run dev` uses SQLite by default. To use the imported Neon database locally, run `DATABASE_BACKEND=postgres PG_SCHEMA=byterival_app npm run dev`. End active games before switching which database you use for a real class.

Keep the verified SQLite backup. To import a different verified SQLite snapshot, use a fresh dedicated schema and the imported application's direct database URL in your ignored environment file:

```sh
DATABASE_PATH=backups/your-verified-snapshot.sqlite \
PG_SCHEMA=byterival_new_import \
CONFIRM_NEON_IMPORT=yes npm run db:transfer-neon
```

The importer checks SQLite integrity, foreign keys, and canonical contents of every transferred table in one transaction. It refuses differing destination rows. Use a fresh schema when importing a later snapshot. Keep regular encrypted backups of the database used by the live site.
