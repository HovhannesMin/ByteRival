# ByteRival

ByteRival runs private classroom quizzes with separate courses, group rosters, historical reports, and cumulative ranked standings. It is an independent lecturer workspace. Course names and links point to their official Academy pages.

Use the [local Student Universe guide](docs/STUDENT_UNIVERSE.md), [brand guidelines](docs/BRAND.md), and [release runbook](docs/PRODUCTION_RELEASE.md) for this release.

## Start on your Mac

With Node.js 24 or newer and npm, run these commands from the project folder.

```sh
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

The lecturer dashboard is at [localhost:5173](http://localhost:5173/) and students join at [localhost:5173/join](http://localhost:5173/join) on the host Mac. Vite prints a **Network** URL for students on the same Wi-Fi. During class, share the host lobby’s QR code or join link. Keep the terminal running.

The seed command is optional. The demo account is `lecturer@byterival.local` with password `ByteRival-Demo-2026!`. Sign in with these credentials to open the demo workspace. The demo contains 12 groups, 144 fictional students, six published ten-question quizzes, three drafts and 25 completed ranked sessions.

To issue credentials for a lecturer, run this command from the project directory:

```sh
npm run lecturer:create -- lecturer@example.edu "Lecturer Name"
```

The command prints the email and a generated password. Give both directly to the lecturer. Run it again with a different email for each additional account. Each account starts with six course categories and empty rosters. Production only accepts real lecturer accounts.

## Run a demo game

1. From **Courses**, open **AI Modern Software Developer**, then **Group 01**.
2. Choose **Host quiz**, then **Host live** on **Programming Fundamentals and AI-Assisted Development**. Use the default assignment. Its ranked slot is available separately from seeded historical assignments.
3. Open the join link on a phone or in a separate browser profile. Enter the six-digit game PIN and a nickname. A QR or join link fills in the PIN.
4. Start the game. After each reveal select **Show Top 3**, then **Next question**. The final podium and game report include the players who joined by nickname.

Use **English / Հայերեն** in the header to switch the interface language. Each browser remembers its choice. Quiz questions, roster names and other authored content appear as entered.

After a game, open **View full results** and choose **Link to student** next to a nickname. Select the student from the game’s group and save. Repeat for each new game whose results should appear on that student’s profile. You can use **Change link** to correct or remove a match. The group leaderboard counts the first eligible ranked result per assignment and student.

## Wi-Fi troubleshooting

- Open the Vite **Network** URL plus `/join` on the phone. A loopback address such as `localhost` points to the phone itself.
- Check that the Mac and phone are on the same usable network. Guest or school Wi-Fi may isolate devices even on the same network name. Ask the network administrator for a permitted network that allows peer connections.
- In macOS **System Settings → Network → Firewall → Options**, check whether Node.js can accept incoming connections. Keep the firewall enabled. Check managed restrictions with the network administrator.
- If the Mac advertises the wrong network interface, set `JOIN_ORIGIN=http://MAC_LAN_IP:5173` in `.env` and restart. Use the address from Vite or your network settings.
- For HTTPS or remote classrooms, follow [deployment](DEPLOYMENT.md). The development server is for trusted local development and classroom networks.

## Commands

| Command | What it does |
|---|---|
| `npm ci` | Install the pinned dependencies |
| `npm run db:migrate` | Apply pending migrations for the selected backend |
| `npm run db:seed` | Add the optional fictional demo workspace |
| `npm run dev` | Start the API and Vite together with same-origin API and socket proxying |
| `npm run typecheck` | Check strict TypeScript |
| `npm run lint` | Run ESLint |
| `npm test` | Run scoring and persistent engine tests |
| `npm run test:e2e` | Run the isolated five-student Playwright workflow with installed Chrome |
| `npm run build` | Build the client and production server |
| `npm start` | Serve the production build with the configured HTTPS origin |

For Playwright on a machine without Chrome, install Chromium with `npx playwright install chromium` and run `PLAYWRIGHT_CHANNEL=chromium npm run test:e2e`. The classroom test uses temporary SQLite data and test-only lecturer credentials.

## Back up and restore

With the app running, use SQLite’s online backup API to create a consistent backup that includes committed WAL data.

```sh
mkdir -p data/backups
sqlite3 data/byterival.sqlite ".backup 'data/backups/quizarena-$(date +%F-%H%M%S).sqlite'"
sqlite3 data/backups/YOUR_BACKUP.sqlite 'PRAGMA integrity_check;'
```

To restore, stop the server, then copy the verified backup to a new filename such as `data/byterival-restored.sqlite`. Set `DATABASE_PATH=data/byterival-restored.sqlite` in `.env`, migrate and restart. Keeping a new filename avoids reusing stale WAL sidecars and preserves the old database. Backups contain rosters, historical answers and uploaded images. Store them as private data.

See [architecture](ARCHITECTURE.md), [requirements](PROJECT_SPEC.md), [verification status](PROGRESS.md), and [deployment](DEPLOYMENT.md).

## PostgreSQL and Render

Local `npm run dev` uses SQLite by default. Production requires PostgreSQL and the `byterival_app` schema in database `byterival`. See [DEPLOYMENT.md](DEPLOYMENT.md) for the Neon connection, account provisioning, and Render Free settings.

Self-registration requires a matching password confirmation and an email code. The isolated local preview shows the code directly.

## V1.1 preview

See [the local walkthrough](V1.1_LOCAL.md) for the isolated demo launch, phone testing, rule definitions, and manual review steps.
