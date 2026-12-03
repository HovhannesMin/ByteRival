# ByteRival classroom ranking

## Lecturer controls

Choose **Accuracy First** or **Speed Based** when creating a quiz or in **Quiz details**. New quizzes default to Accuracy First. Earlier quizzes use their legacy Speed Based setting until edited. A copied quiz carries its source setting. The host dialog offers a one-session override for Classic games and previews the effect on the same two example players. Starting a room saves its mode with the frozen session. A lecturer rematch takes the source session's mode. Lightning Round, Level Up and Neural Challenge retain the rules of their respective game formats. In the Practice Arena, Neural Challenge compares activated nodes first. The existing official live implementation uses points ordering for the specialized formats.

## Scores, places and accuracy

The server calculates eligible answers and ranks from accepted submissions and server-recorded response times. Accuracy First compares number correct, earned points and total time spent on correct answers, in that order. Exact ties share a competition place, such as 1, 1, 3. Stable IDs determine the display order within a shared place. Speed Based uses the legacy points, correct count, correct response time and stable ID order. In a new Accuracy First session, each correct eligible answer earns 1,000 points and all other answers earn zero. Two correct answers earn 2,000 points. Speed Based applies the existing per-question values and configured timing rule. Completed sessions keep their stored points, even if the quiz is edited later.

Accuracy is correct answers divided by eligible questions presented. Eligible questions include wrong answers, unanswered questions and timeouts. Skipped rounds and Fun Polls are excluded. A result with no eligible questions has no measurable accuracy and contributes no accuracy-board entry. The existing score and accuracy denominators stored for historical sessions remain the source for their reports and exports.

Migration 015 adds quiz and game mode columns with a Speed Based compatibility default. It adds an optional shared display rank alongside the existing unique result position. Finalization stores both atomically. Reopening a podium or report reads the saved place, points and eligible-question count. Independent practice keeps its own rooms, storage and scoring.

## Aggregate leaderboards

Lecturer and authorized student views offer **Official Points Leaderboard** and **Accuracy Leaderboard**. Both use the existing first eligible official result per assignment and student. Eligible attempts are resolved before applying the period filter. Monthly boundaries use the group's timezone. Accuracy sums correct answers and eligible questions across sessions, divides the two totals, then orders by the ratio. Equal ratios compare eligible question counts, and an exact aggregate tie shares its place. The board displays the denominator and credited session count. Public QR share links continue to serve the official points view.

## Run locally

With Node.js 24 and no other listener on the preview ports:

```sh
cd /Users/hovo/Desktop/ByteRival
npm ci
npm run preview:ranking
```

Open [the ranking preview](http://localhost:5387). The launcher uses a separate fictional SQLite database, `data/byterival-ranking-preview.sqlite`. Use the development lecturer listed in the [README](../README.md). Open **Create quiz** for the selector or **Group leaderboards** for the two official views. The local API listens on loopback port 5327, and Vite also advertises a Wi-Fi URL.

## Manual release and rollback

With owner approval, take and restore a fresh direct PostgreSQL backup into an isolated database. Verify the production database, schema and readiness, then use the existing [release and recovery procedure](PRODUCTION_RELEASE.md).

```sh
cd /Users/hovo/Desktop/ByteRival
git fetch origin
git switch main
git pull --ff-only origin main
git merge --ff-only feature/byterival-ranking-modes
npm ci
npm run build
git rev-parse HEAD
git push origin main
```

Deploy that exact SHA manually in Render during a classroom maintenance window. Startup applies migration 015 in the dedicated production schema. Verify HTTPS, an existing report, Accuracy First and Speed Based test rooms, a reconnection, and both aggregate boards. Local rollback checkpoint is `pre-ranking-mode-update` at `088039069524eee8314374a2e9acb6966a9d74ca`.

For a release rollback before an Accuracy First room has been used, redeploy the prior live SHA from Render and keep the additive columns in place. The previous verified production release was `b5fd81ea0866fb4558bc86ad22324293bbf0b5a6`. Check Render history for the actual live predecessor at release time. Preserve the production backup. Once an Accuracy First session has been played, use a forward fix that reads `ranking_mode` and `shared_rank`. An earlier build only understands the unique result order and can misdisplay a shared place. Use a separate database and the matching backup to recover or rehearse any rollback.
