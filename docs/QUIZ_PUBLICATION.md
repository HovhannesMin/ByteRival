# Quiz publication and access

In the lecturer Quiz Editor, **Save** updates the draft. **Publish quiz** validates the draft and opens access settings. When the server confirms success, the dialog shows the approved version and access settings. The Quiz Library shows the active permissions and links back to the dialog. A failed request keeps the selections so the lecturer can retry.

| Permission | Availability |
| --- | --- |
| Official Classroom | Allows a ranked game hosted by the lecturer with the existing classroom admission requirements. |
| Student Solo Practice | Enables practice for selected groups. Lecturers can also opt to share solo practice with all signed-in students. |
| Student Private Rooms | Lets verified students in selected groups host unranked private practice rooms. |
| Public Guest Access | Defaults to off. If explicitly enabled, the approved quiz appears in Guest Workspace for anyone to practice. |

Saving further edits keeps the active version and permissions in place. Publishing new edits with the same permissions approves the new version for those audiences. Removing a permission or unpublishing closes access for new sessions. Historical official results remain attached to their original game versions. Practice and guest play use separate score paths.

## Implementation

- Editor, Quiz Library, access dialog, layout and Armenian strings in `client/editor.tsx`, `client/quiz-publication.tsx`, `client/quiz-publication.css` and `client/armenian.ts`.
- Shared request and response types in `shared/model.ts` and `shared/publication.ts`.
- Publication, catalog, classroom and practice authorization in `server/http.ts`, `server/quiz-publication.ts`, `server/academy.ts`, `server/game.ts`, `server/practice.ts`, `server/student-staff-routes.ts` and `server/guest-practice.ts`. `server/index.ts` ensures an integrity event triggered by disconnecting a guest is recorded in its own PostgreSQL queue entry when a broadcast is in progress.
- Additive schema and transfer support in `migrations/017_quiz_publications.sql` and `server/transfer-to-postgres.ts`. It adds a pointer to the approved version and stores its course, description, cover, ranking mode and Official Classroom setting. The current permissions and legacy published quizzes retain their visibility at upgrade.
- Regression coverage in `tests/classroom.spec.ts` and `tests/student-universe.test.ts`.

## Verification

Type checking, lint and the production build passed. Each database backend passed 38 automated tests and seven Chrome workflows. The publication workflow covers CSV and structured prompts, version freezing, denied access, unpublish, an official ranked classroom game and isolated practice scoring.

## Release and rollback

The checkpoint branch `backup/pre-quiz-publishing-fix` and tag `pre-quiz-publishing-fix-stable` both point to `3089208011c410dd89abec35e75ac0c2a34f3750`. The previous live Render revision was `072ab60e16d2eeb6e70ed780ff101190b13da14a`. Startup runs pending migrations transactionally before the server becomes ready. The pre-release Neon backup was restored to an isolated PostgreSQL instance and migration 017 was rehearsed there. The restored database matched all 37 backed-up tables, and migration 017 preserved the existing rows and quiz access.

If rollback is necessary, first confirm classrooms are idle. Redeploy the known previous revision to the same Render service and verify health. Pause edits to affected quizzes while that revision is live because it reads the saved quiz as the classroom source. Retain migration 017 and the approved version data. Keep the private pre-release backup for separate recovery review.
