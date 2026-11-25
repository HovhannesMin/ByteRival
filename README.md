# QuizArena

QuizArena runs private classroom quizzes with separate courses, group rosters, historical reports, and cumulative ranked standings. It is an independent lecturer workspace. Course names and links point to their official Academy pages.

## Start on your Mac

With Node.js 24 or newer and npm, run these commands from the project folder.

```sh
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

The lecturer dashboard is at [localhost:5173](http://localhost:5173/) and students join at [localhost:5173/join](http://localhost:5173/join) on the host Mac. Vite prints a **Network** URL for students on the same Wi-Fi. During class, share the host lobby’s QR code or join link. Keep the terminal running.

The seed command is optional. The demo account is `lecturer@quizarena.local` with password `QuizArena-Demo-2026!`. **Explore the demo workspace** signs in with the same credentials. The demo contains 12 groups, 144 fictional students, six published ten-question quizzes, three drafts and 25 completed ranked sessions.

For a real classroom, choose **Set up a separate classroom workspace** on the Mac. That account starts with the six course categories and its own empty rosters. A remote setup requires a matching `SETUP_TOKEN` in `.env`. Production disallows demo sign-in and demo seeding.

## Run a demo game

1. From **Courses**, open **AI Modern Software Developer**, then **Group 01**.
2. Choose **Host quiz**, then **Host live** on **Programming Fundamentals and AI-Assisted Development**. Use the default assignment. Its ranked slot is available separately from seeded historical assignments.
3. Open the join link in a different browser profile, private window, or phone. If opening the join page directly, enter the six-digit PIN.
4. Use any of the access codes below. Each one belongs to a different fictional student in that group. Use a separate browser context or device for each simultaneous player.
5. Start the game. After each reveal select **Show Top 3**, then **Next question**. The final podium saves the report and updates the group’s leaderboard.

| Fictional student | Demo access code |
|---|---|
| Arpi Cloudvale | `DEMO-AAPL-AYAX` |
| Areg Novafox | `DEMO-AAPL-AYBX` |
| Mane Mooncraft | `DEMO-AAPL-AYCX` |
| Narek Starling | `DEMO-AAPL-AYDX` |
| Lusin Willowbyte | `DEMO-AAPL-AYEX` |

For a live classroom roster, each new or reset student access code is shown once and can be exported. Share it privately. Rejoining with the same code from another device moves that player’s room session to the new browser.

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
| `npm run db:migrate` | Apply pending SQLite migrations |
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
sqlite3 data/quizarena.sqlite ".backup 'data/backups/quizarena-$(date +%F-%H%M%S).sqlite'"
sqlite3 data/backups/YOUR_BACKUP.sqlite 'PRAGMA integrity_check;'
```

To restore, stop the server, then copy the verified backup to a new filename such as `data/quizarena-restored.sqlite`. Set `DATABASE_PATH=data/quizarena-restored.sqlite` in `.env`, migrate and restart. Keeping a new filename avoids reusing stale WAL sidecars and preserves the old database. Backups contain rosters, historical answers and uploaded images. Store them as private data.

See [architecture](ARCHITECTURE.md), [requirements](PROJECT_SPEC.md), [verification status](PROGRESS.md), and [deployment](DEPLOYMENT.md).
