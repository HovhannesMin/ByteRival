# ByteRival — Complete Real-Time Multiplayer Educational Quiz Platform

## 1. ROLE AND PRIMARY OBJECTIVE

Act as a senior full-stack software engineer, software architect, UI/UX designer, product designer, multiplayer game developer, database engineer, security engineer, and QA engineer.

Your mission is to independently design, implement, test, and launch a complete, production-oriented educational multiplayer quiz platform named **QuizArena**.

I am a lecturer at Picsart Academy, and I organize interactive educational quizzes for different student groups every week.

I currently use Kahoot:

https://create.kahoot.it/creator

I want to replace my existing Kahoot workflow with my own independent, visually impressive, secure, and reliable platform.

QuizArena must combine the exciting real-time classroom experience of Kahoot with permanent course management, student groups, persistent student profiles, original animated characters, historical quiz results, and cumulative group leaderboards.

This is a real application intended for regular classroom use, not a portfolio mockup, landing page, or static frontend prototype.

## 2. PROJECT WORKSPACE — IMPORTANT

I have already manually created the project folder on my macOS Desktop:

`~/Desktop/QuizArena`

This folder should be the current Codex project workspace.

Before implementation:

- Verify the current working directory.
- Inspect the existing workspace and development environment.
- Work directly inside the existing QuizArena folder.
- Do not create another QuizArena folder inside it.
- Do not create an unrelated project elsewhere on my Desktop.
- Do not modify files outside the selected workspace unnecessarily.
- Preserve any existing relevant project files.

Create all required source code, configuration, assets, database files, migrations, documentation, and tests inside the project workspace.

Install the required dependencies, configure the development environment, implement the application, run tests, fix errors, and launch the development server.

Do not merely provide code examples or explain what I should do.

Actually build the application using the available terminal, filesystem, browser, and development tools.

Make reasonable implementation decisions independently.

Do not interrupt development with unnecessary questions. Request permission only when genuinely necessary for external actions, sensitive operations, or destructive changes.

## 3. DEVELOPMENT EFFICIENCY AND USAGE OPTIMIZATION

Optimize token usage, context usage, execution time, and development efficiency without compromising functionality, security, or visual quality.

At the beginning of implementation, create:

- `PROJECT_SPEC.md` — complete product requirements and acceptance criteria.
- `AGENTS.md` — concise persistent engineering instructions.
- `PROGRESS.md` — completed work, pending tasks, current phase, next steps, and known issues.
- `ARCHITECTURE.md` — technical architecture and important decisions.

Treat these documents as persistent project memory.

Follow these rules:

- Avoid unnecessarily verbose explanations.
- Do not repeatedly print large source files into the conversation.
- Avoid repeatedly reading unchanged files.
- Use targeted searches and inspect only relevant code.
- Reuse existing components, utilities, and services.
- Do not rewrite working functionality without a valid reason.
- Avoid unnecessary dependencies and overengineering.
- Prefer a modular monolith over unnecessary microservices.
- Implement features in logical, independently testable phases.
- Run focused tests during implementation.
- Run comprehensive tests at meaningful milestones.
- Fix root causes instead of repeatedly applying temporary patches.
- Keep progress documentation concise and up to date.
- Initialize a local Git repository if one does not already exist.
- Create local Git checkpoints after successfully completed phases.
- Do not push code to a remote repository without permission.
- Do not spend excessive resources researching minor decisions.
- Prioritize the complete functional MVP before optional enhancements.
- Never sacrifice security, data integrity, or multiplayer reliability to save tokens.

If the context window becomes large, or work needs to be resumed in a new session, use the project documentation to recover the current state efficiently.

Keep `PROGRESS.md` accurate enough that another Codex session can continue implementation without rereading the entire conversation.

Do not stop after creating the implementation plan.

## 4. REFERENCE PRODUCT

Use Kahoot as the primary functional reference.

Reference websites:

- https://create.kahoot.it/creator
- https://kahoot.it/
- https://support.kahoot.com/

Study the relevant public documentation and available interfaces for:

- Quiz creation
- Question configuration
- Answer selection
- Game PINs
- Private game lobbies
- Player joining
- Animated characters
- Real-time multiplayer gameplay
- Question countdowns
- Correct answer reveals
- Answer distribution
- Scoring
- Live leaderboards
- Winner podiums
- Game reports

If browser interaction is available, explore the publicly accessible interface and test an authorized demonstration game.

Do not bypass authentication or access restrictions.

If some Kahoot functionality cannot be inspected, continue using the requirements in this specification.

Kahoot is a functional and experiential reference, not a source of copied proprietary code, branding, character assets, or audio.

Create an original QuizArena visual identity.

The final application should deliver a similarly exciting educational experience while offering additional capabilities specifically designed for Picsart Academy.

## 5. RECOMMENDED TECHNOLOGY STACK

Use a modern, reliable, maintainable full-stack TypeScript architecture.

Preferred technologies:

### Frontend

- React
- TypeScript with strict mode
- Vite
- Tailwind CSS
- shadcn/ui where appropriate
- Motion / Framer Motion
- Lucide icons
- React Router
- TanStack Query where useful
- React Hook Form
- Zod
- Recharts or an equivalent lightweight charting library

### Backend

- Node.js
- Express
- Socket.IO
- TypeScript
- Prisma ORM
- SQLite for local development
- Documented PostgreSQL production configuration
- Secure cookie-based authentication
- Zod request and event validation

### Testing and tooling

- Vitest
- Playwright
- ESLint
- Prettier
- Git

Use compatible stable dependency versions.

You may adjust the architecture if a different approach offers clear benefits, but avoid unnecessary complexity.

Prefer a single repository with clearly separated frontend, backend, and shared modules.

The application must not depend on a Kahoot subscription, paid APIs, or paid third-party services for its core functionality.

## 6. PICSTART ACADEMY COURSE STRUCTURE

QuizArena is specifically designed for lecturers at Picsart Academy.

Seed the application with these six official course categories.

### Course 1 — AI Modern Software Developer

Official course URL:

https://picsartacademy.am/en/courses/modern-ai-software-developer

Suggested visual identity:

- Purple and indigo accents
- Software development illustrations
- Code, terminal, and AI-related elements

### Course 2 — AI DevHack

Official course URL:

https://picsartacademy.am/en/courses/devhack

Reference course image:

https://picsartacademy.am/_next/image?url=https%3A%2F%2Fapi.picsartacademy.am%2Fuploads%2Fmedia%2Fmedia-1786365369913-836881880.png&w=3840&q=75

Suggested visual identity:

- Electric blue and cyan accents
- Futuristic development visuals
- AI-powered coding elements

### Course 3 — AI UX/UI

Official course URL:

https://picsartacademy.am/en/courses/uxui

Reference course image:

https://picsartacademy.am/_next/image?url=https%3A%2F%2Fapi.picsartacademy.am%2Fuploads%2Fmedia%2Fmedia-1786365697146-906898055.png&w=3840&q=75

Suggested visual identity:

- Pink and purple accents
- Interface components
- Product design and prototyping visuals

### Course 4 — AI Application Development

Official course URL:

https://picsartacademy.am/en/courses/aiappdev

Reference course image:

https://picsartacademy.am/_next/image?url=https%3A%2F%2Fapi.picsartacademy.am%2Fuploads%2Fmedia%2Fmedia-1786365499516-106827291.png&w=3840&q=75

Suggested visual identity:

- Teal and green accents
- Application interfaces
- Mobile, web, and AI integration elements

### Course 5 — AI Graphic Design

Official course URL:

https://picsartacademy.am/en/courses/graphic-design

Suggested visual identity:

- Orange and yellow accents
- Creative geometric compositions
- Typography and digital design elements

### Course 6 — AI

Official course URL:

https://picsartacademy.am/en/courses/ai

Reference course image:

https://picsartacademy.am/_next/image?url=https%3A%2F%2Fapi.picsartacademy.am%2Fuploads%2Fmedia%2Fmedia-1786365262756-387579092.png&w=3840&q=75

Suggested visual identity:

- Indigo and violet accents
- Artificial intelligence illustrations
- Neural networks and generative AI elements

Use the provided course pages and images as visual references.

If I have appropriate permission to use the official course images, support importing and storing them locally as course covers.

Otherwise, create original course illustrations inspired by the subject matter.

Do not make the application dependent on external image hotlinks.

Do not imply that QuizArena is an officially endorsed Picsart Academy product unless explicitly authorized.

The application must allow the lecturer to add new course categories, edit existing categories, change course covers, and archive courses.

Do not hardcode the six courses exclusively into the UI. Store them in the database as configurable course records.

## 7. COURSE AND GROUP HIERARCHY

Implement the following hierarchy:

```text
QuizArena
→ Courses
→ Student Groups
→ Students
→ Quiz Assignments
→ Live Quiz Sessions
→ Historical Results
→ Group Leaderboards
```

Each course can contain unlimited independent student groups.

Examples:

AI Modern Software Developer:

- Group 01
- Group 02
- Group 03

AI DevHack:

- Group 01
- Group 02

AI UX/UI:

- Group 01
- Group 02

AI Application Development:

- Group 01
- Group 02

AI Graphic Design:

- Group 01
- Group 02

AI:

- Group 01
- Group 02

These are examples, not fixed limits.

Every group must have its own:

- Students
- Quiz assignments
- Live game sessions
- Quiz history
- Individual student statistics
- Cumulative Top 5 leaderboard
- Analytics

Different groups within the same course must remain completely isolated.

For example, the points earned by a student in AI UX/UI Group 01 must never automatically affect AI UX/UI Group 02 or another course.

## 8. USER ROLES AND AUTHENTICATION

Implement two primary user roles.

### Lecturer

The lecturer must be able to:

- Securely log in.
- Manage courses.
- Create and manage groups.
- Add and manage students.
- Create quizzes.
- Assign quizzes to groups.
- Host live quiz sessions.
- Generate private game PINs.
- Monitor and control live games.
- View historical results.
- View student statistics.
- View cumulative leaderboards.
- Export results.
- Configure gameplay preferences.

### Student

Students must be able to:

- Open QuizArena on a phone, tablet, or computer.
- Enter a six-digit game PIN.
- Verify their identity with a simple student-specific access code.
- Join the authorized private room.
- Receive a randomly assigned character.
- Answer live questions.
- Earn points.
- View personal results.
- View their authorized group leaderboard.
- Reconnect without losing their progress.

Students should not need to complete a complicated registration process.

Use permanent internal student IDs.

Never identify students solely by their display name or nickname.

Implement secure lecturer authentication, password hashing, protected routes, role-based authorization, and secure student session tokens.

Provide a first-run lecturer account setup process.

Development demo credentials must never become production credentials.

## 9. LECTURER DASHBOARD

Build a premium, visually refined lecturer dashboard.

Sidebar navigation:

- Overview
- Courses
- My Groups
- Students
- Quiz Library
- Create Quiz
- Live Sessions
- Leaderboards
- Reports & Analytics
- Settings

Dashboard overview metrics:

- Total courses
- Active groups
- Total students
- Created quizzes
- Completed quiz sessions
- Average student accuracy
- Most active group

Include:

- Beautiful course cards
- Recent activity
- Recently completed quizzes
- Draft quizzes
- Quick actions
- Active session indicators
- Top-performing students
- Meaningful empty states

Course cards should display:

- Course cover illustration
- Official course title
- Number of groups
- Number of students
- Number of quizzes
- Course-specific accent color
- Open Course button

All displayed metrics must be connected to actual database records.

Do not use hardcoded production dashboard statistics.

## 10. COURSE AND GROUP MANAGEMENT

When the lecturer opens a course, display all groups belonging to it.

Allow the lecturer to:

- Create a group.
- Rename a group.
- Edit its description.
- Assign a group color and icon.
- Set a start date.
- Archive or restore a group.
- Add students.
- Import students using CSV.
- Assign quizzes to the group.

Every group page should include these sections:

- Overview
- Students
- Quizzes
- Quiz History
- Leaderboard
- Analytics
- Settings

Group overview should display:

- Group name
- Parent course
- Student count
- Completed quizzes
- Average accuracy
- Recent activity
- Current Top 5 students
- Create Quiz button
- Host Quiz button

Student information should include:

- Stable database ID
- First name
- Last name
- Display name
- Group membership
- Assigned avatar
- Student access code
- Enrollment date
- Active or archived status

Support students belonging to multiple groups while maintaining separate scores for each group.

Do not permanently delete historical results when a student or group is archived.

## 11. PROFESSIONAL QUIZ CREATOR

Create a polished Kahoot-inspired visual quiz editor with original styling.

Use a three-column desktop layout:

Left panel:

- Question list
- Question thumbnails
- Add Question button
- Drag-and-drop reordering
- Duplicate and delete actions

Center panel:

- Question text editor
- Optional image
- Optional code snippet
- Large visual answer cards
- Correct answer selection

Right panel:

- Question type
- Countdown duration
- Maximum points
- Scoring mode
- Answer randomization
- Question configuration

The lecturer must be able to:

- Create quizzes from scratch.
- Enter a title and description.
- Upload a cover image.
- Select the associated course.
- Assign the quiz to a specific group.
- Add unlimited questions.
- Edit questions.
- Duplicate questions.
- Delete questions.
- Reorder questions.
- Automatically save drafts.
- Preview the quiz.
- Duplicate complete quizzes.
- Reuse quizzes across different groups.
- Archive quizzes.
- Publish quizzes.
- Host quizzes immediately.

Support these question types:

1. Single-choice multiple choice
2. True or false
3. Multiple correct answers

Design the architecture to support future question types without rewriting the game engine.

Each question should support:

- Question text
- Two to six answer options where appropriate
- Correct answer selection
- Optional explanation
- Optional question image
- Optional answer images
- Optional programming code snippet
- Configurable countdown duration
- Configurable maximum points
- Optional answer randomization

Timer presets:

- 5 seconds
- 10 seconds
- 15 seconds
- 20 seconds
- 30 seconds
- 45 seconds
- 60 seconds
- 90 seconds
- 120 seconds

Point presets:

- 0 points
- 500 points
- 1,000 points
- 2,000 points

Allow validated custom values.

Provide visual answer cards with distinguishable geometric symbols and colors.

Support Armenian and English question text.

Preserve Unicode correctly.

Support syntax-highlighted programming code snippets.

Provide bulk question import using CSV and JSON, including example import templates.

Validate all questions before publishing or hosting.

Never allow an invalid quiz to enter a ranked live session.

## 12. QUIZ LIBRARY

Create a central reusable quiz library.

Each quiz card should display:

- Cover image
- Quiz title
- Course category
- Assigned groups
- Number of questions
- Estimated duration
- Draft or published status
- Last edited date
- Number of completed sessions

Provide actions:

- Edit
- Preview
- Duplicate
- Assign to Group
- Host Live
- View Results
- Archive

Support searching, filtering, and sorting by course, group, status, title, and modification date.

The lecturer should be able to create a quiz once and reuse its content across multiple groups.

Historical session results must remain associated with the quiz version that was actually played.

## 13. PRIVATE LIVE QUIZ ROOMS

When the lecturer selects a quiz and clicks Host Live, create an independent real-time game session.

Generate a secure six-digit numeric game PIN that is unique among active rooms.

The game lobby should display:

- QuizArena branding
- Quiz title
- Course name
- Group name
- Large game PIN
- QR code
- Copyable student join link
- Number of connected students
- Student display names
- Animated student characters
- Start Game button
- Lock Room button
- Fullscreen button
- Sound controls

Allow the lecturer to remove unauthorized participants.

Only students authorized for the selected group should be able to join ranked sessions.

Provide optional guest access for unranked demonstration games.

Prevent duplicate student participation within the same session.

Expire rooms after completion or cancellation.

Use rate limiting to reduce PIN guessing and abuse.

Support multiple simultaneous independent rooms without state leakage.

## 14. STUDENT JOINING EXPERIENCE

Build a beautiful mobile-first student landing page.

The primary interface should display:

- QuizArena logo
- Enter Game PIN field
- Join Game button
- Playful animated characters
- Clear error messages

Student joining flow:

1. Enter or scan the game PIN.
2. Identify the student within the authorized group.
3. Verify the student's access code.
4. Load the student's permanent character.
5. Display an animated welcome screen.
6. Enter the waiting lobby.
7. Wait for the lecturer to start.

Students should be able to join using phones, tablets, or laptops.

If a student refreshes the page, closes the tab, or temporarily loses connectivity, allow secure reconnection to the same active session.

Recover:

- Student identity
- Assigned character
- Current game state
- Submitted answer status
- Current session score
- Ranking

Display clear connected, disconnected, and reconnecting states.

## 15. ORIGINAL CHARACTER AND AVATAR SYSTEM

Create at least 20 original, visually distinct character designs.

Possible character themes:

- Fox
- Panda
- Robot
- Alien
- Cat
- Frog
- Penguin
- Dinosaur
- Octopus
- Space explorer
- Friendly monster
- Wizard
- Ghost
- Dragon
- Unicorn
- Axolotl
- Owl
- Bear
- Chameleon
- Astronaut

Create original SVG illustrations, CSS illustrations, or other locally stored graphical assets.

The characters should be cute, expressive, colorful, playful, memorable, and suitable for an educational environment.

Give them distinct:

- Silhouettes
- Colors
- Facial expressions
- Accessories
- Personalities
- Animation characteristics

Do not use simple emojis as the final avatar system.

When a student profile is created, automatically assign a random character and save the assignment permanently.

Avoid identical avatar variations within the same group whenever possible.

Characters should appear in:

- Student profiles
- Game lobbies
- Question screens
- Answer feedback
- Live leaderboards
- Final podiums
- Permanent group leaderboards

Implement reusable lightweight animations:

- Blinking
- Bouncing
- Waving
- Idle movement
- Cheering
- Celebrating
- Thinking

Optimize animations for mobile devices.

The lecturer may regenerate a student's character when needed.

Character changes must not affect identity or historical scores.

## 16. REAL-TIME MULTIPLAYER GAME ENGINE

Implement genuine multiplayer gameplay using Socket.IO.

The server must be authoritative for:

- Game state
- Participant identity
- Question order
- Question deadlines
- Answer validation
- Response time
- Scores
- Rankings
- Session completion

Use an explicit game state machine:

- LOBBY
- QUESTION_INTRO
- QUESTION_ACTIVE
- QUESTION_CLOSED
- ANSWER_REVEAL
- ROUND_LEADERBOARD
- FINAL_PODIUM
- COMPLETED
- CANCELLED

Game flow:

1. Lecturer starts the game.
2. Display an animated 3-2-1 countdown.
3. Present the first question.
4. Start the synchronized countdown timer.
5. Students independently submit answers.
6. Update the host's answer submission counter.
7. Close the question when time expires or all eligible participants have answered.
8. Reveal the correct answer.
9. Display answer distribution statistics.
10. Display the current animated Top 3 leaderboard.
11. Wait for the lecturer to continue.
12. Repeat for all remaining questions.
13. Display the final winner podium.
14. Finalize and persist the session results.
15. Automatically update the cumulative group leaderboard.

Prevent:

- Duplicate answers
- Late answers
- Unauthorized state changes
- Score manipulation
- Client timer manipulation
- Incorrect participant identification
- Correct-answer leakage before the reveal
- Cross-room event leakage

Use server timestamps and synchronized deadlines.

Use stable answer option IDs even when answers are randomized.

Persist enough game state to recover from temporary connectivity interruptions and, where supported, server restarts.

Define deterministic recovery behavior for interrupted sessions.

## 17. LECTURER LIVE PRESENTATION

Create a dedicated fullscreen presentation interface optimized for large monitors and classroom projectors.

Display:

- Quiz title
- Question number
- Question text
- Optional question image
- Optional code snippet
- Large animated countdown timer
- Large colorful answer cards
- Progress indicator
- Number of submitted answers

Lecturer controls:

- Start
- Continue
- Reveal Results
- Skip Question
- End Game
- Lock Room
- Fullscreen
- Music On/Off
- Sound Effects On/Off

Require confirmation before prematurely ending a ranked session.

Skipped questions should have explicit scoring and reporting behavior.

Include useful keyboard shortcuts.

Make the interface readable from the back of a classroom.

Separate confidential administrative data from projector-facing information.

## 18. STUDENT LIVE GAME INTERFACE

Students should see the question and answer options directly on their own devices.

Design a responsive, touch-friendly interface with:

- Large answer buttons
- Visible geometric answer symbols
- Question text
- Countdown timer
- Question progress
- Student avatar
- Current session score
- Connection status

After answering:

- Immediately confirm successful submission.
- Lock the submitted answer.
- Display a waiting animation.
- Preserve the answer when reconnecting.

After the answer reveal, display:

- Correct or incorrect feedback
- Correct answer
- Optional lecturer-provided explanation
- Points earned
- Total session points
- Personal ranking
- Correct answer streak
- Positive or neutral motivational feedback

Avoid humiliating students with low scores.

Support reduced-motion preferences and optional haptic feedback.

## 19. SCORING SYSTEM

Create a fair, transparent, server-authoritative scoring system.

For incorrect or unanswered questions, award zero points.

For correct answers in Speed + Accuracy mode:

`score = round(maxPoints * (1 - 0.5 * clamp(responseTime / timeLimit, 0, 1)))`

Use server-measured response times.

Example for a 20-second question worth 1,000 points:

- Immediate correct answer: approximately 1,000 points.
- Correct answer after 5 seconds: 875 points.
- Correct answer after 10 seconds: 750 points.
- Correct answer after 15 seconds: 625 points.
- Correct answer immediately before the deadline: approximately 500 points.
- Incorrect answer: 0 points.
- Late answer: 0 points.

Support two scoring modes:

### Speed + Accuracy

Points depend on correctness and response speed.

### Accuracy Only

Every correct answer receives the full configured points.

For multiple-correct-answer questions, use exact-set matching by default.

Track streaks as visual achievements without adding additional points by default.

Use deterministic session ranking tie-breakers:

1. Higher total points
2. Higher number of correct answers
3. Lower total correct-answer response time
4. Stable internal student ID

Write focused unit tests for scoring, timer boundaries, multiple-answer validation, invalid submissions, and tie-breaking.

## 20. LIVE TOP 3 LEADERBOARD AFTER EVERY QUESTION

This is a mandatory core feature.

After every question, display a visually impressive animated leaderboard containing the three highest-scoring students in the CURRENT quiz session.

Each entry must include:

- Rank
- Original student avatar
- Student name
- Current session points
- Points earned during the latest question
- Ranking movement indicator
- Correct answer streak

Use:

- Gold styling for first place
- Silver styling for second place
- Bronze styling for third place
- Smooth position-change animations
- Score count-up animations
- Character reactions

Allow the lecturer to expand the leaderboard to display all participants.

The live leaderboard must be calculated exclusively from scores earned in the current game session.

Never include points from previous quizzes.

Handle sessions with fewer than three students correctly.

## 21. FINAL WINNER PODIUM

At the end of every completed quiz, display a cinematic animated winner podium.

Reveal winners in this order:

1. Third place
2. Second place
3. First place

Include:

- Animated podium platforms
- Gold, silver, and bronze medals
- Original animated characters
- Confetti
- Particle effects
- Score count-up animations
- Winner names
- Final session scores
- Original celebratory audio
- Smooth camera-like transitions

The first-place winner should receive a special visual celebration.

Create a memorable game-show-style ending.

Respect accessibility preferences and provide sound and reduced-motion controls.

After the podium, provide:

- View Full Results
- Open Group Leaderboard
- Return to Group
- Host Another Quiz

Handle fewer than three participants gracefully.

## 22. PERMANENT CUMULATIVE GROUP LEADERBOARD

This is one of the most important features that differentiates QuizArena from Kahoot.

Every group must have a permanent cumulative leaderboard that aggregates eligible completed quiz scores across the entire course duration.

Example:

Student David:

- Week 1 Quiz: 8,500 points
- Week 2 Quiz: 9,200 points
- Week 3 Quiz: 7,800 points

Total: 25,500 points

Student Anna:

- Week 1 Quiz: 9,000 points
- Week 2 Quiz: 8,000 points
- Week 3 Quiz: 9,500 points

Total: 26,500 points

Anna must rank above David in the cumulative group leaderboard.

Create a dedicated visually impressive Group Leaderboard page.

Highlight the Top 5 students with:

- Rank
- Original avatar
- Student name
- Cumulative points
- Completed quizzes
- Average accuracy
- Number of wins
- Ranking movement

Display the full group ranking underneath the highlighted Top 5.

Provide filters:

- All Time
- This Week
- This Month
- Custom Date Range

All Time must be the default.

Use the group's configured timezone, defaulting to Asia/Yerevan, when calculating date-based filters.

Every group's leaderboard must remain completely independent.

Never combine unrelated group scores.

Only completed, eligible ranked sessions should contribute to cumulative results.

Exclude:

- Demo games
- Cancelled games
- Unranked practice games
- Invalidated sessions

Prevent accidental duplicate scoring when a quiz is replayed.

By default, count one eligible completed ranked attempt per assigned quiz per student.

When the lecturer intentionally wants the same quiz content to count again, allow a new ranked assignment.

Use transactions, database constraints, and idempotent result finalization.

Allow the lecturer to exclude an invalid session from cumulative scoring through an explicit audited action.

Preserve original historical records.

Calculate group rankings from authoritative historical result records.

Do not trust client-side totals.

Use consistent cumulative tie-breaking based on total points, correct answers, correct-answer response times, and stable student IDs.

## 23. STUDENT PROFILES AND ACHIEVEMENTS

Create individual student profile pages.

Display:

- Student name
- Original assigned character
- Course and group memberships
- Cumulative group points
- Current group ranking
- Completed quizzes
- Average accuracy
- Best quiz performance
- Number of wins
- Correct answer statistics
- Quiz history
- Score progression chart
- Earned achievements

Suggested achievements:

- First Quiz
- First Victory
- Perfect Score
- Five Correct Answers in a Row
- Ten Correct Answers in a Row
- Five Quizzes Completed
- Consistent Performer

Achievements should not modify ranked points unless explicitly configured.

Keep all achievements and score calculations group-aware.

## 24. REPORTS AND ANALYTICS

After each completed quiz, create a permanent report.

Include:

- Quiz title
- Course
- Group
- Date and time
- Participant count
- Average score
- Average accuracy
- Highest score
- Lowest score
- Complete session rankings
- Student answers
- Response times
- Question-by-question performance
- Most difficult questions
- Most frequently selected incorrect answers

Group analytics should include:

- Quiz participation trends
- Score progression
- Average accuracy over time
- Quiz completion statistics
- Most challenging questions
- Historical top-performing students

Use meaningful charts connected to real data.

Allow CSV exports for:

- Session reports
- Individual student results
- Group cumulative leaderboards
- Group rosters

Protect student-level reports from unauthorized access.

## 25. VISUAL DESIGN DIRECTION

QuizArena must have exceptional visual quality.

Combine premium SaaS design with the playful energy of an immersive multiplayer game.

The visual quality should feel intentional and cohesive rather than generated from a generic dashboard template.

Use an original brand identity.

Suggested visual system:

- Deep navy backgrounds
- Dark purple gameplay environments
- Electric purple accents
- Vibrant blue accents
- Colorful answer cards
- Gold, silver, and bronze ranking elements
- Beautiful typography
- Rounded components
- Subtle gradients
- Refined shadows
- Carefully designed spacing
- Original illustrations
- Smooth transitions
- Ambient gameplay effects

Create a consistent design token system for:

- Colors
- Typography
- Spacing
- Border radii
- Shadows
- Motion
- Component states

The lecturer dashboard should feel clean, organized, modern, and professional.

The gameplay interface should feel immersive, energetic, colorful, and exciting.

The course pages should have their own distinctive visual accent colors while preserving the QuizArena brand.

Support:

- Desktop
- Tablet
- Mobile
- Large classroom projectors
- Light mode for administrative interfaces
- Dark mode for administrative interfaces
- Immersive dark gameplay theme

Avoid:

- Generic template aesthetics
- Excessive gradients
- Cluttered layouts
- Random inconsistent spacing
- Excessive animations
- Unnecessary decorations
- Hardcoded mock statistics
- Placeholder illustrations in the finished application

Ensure proper keyboard accessibility, contrast, focus states, readable typography, and responsive layouts.

Never rely on color alone to communicate correctness or important information.

## 26. ANIMATIONS AND AUDIO

Implement lightweight, polished animations.

Required gameplay animations:

- Player joining
- Character idle movement
- Lobby transitions
- Question transitions
- Countdown
- Answer selection
- Correct answer celebration
- Score count-up
- Leaderboard ranking changes
- Winner podium reveals
- Confetti celebration

Create original or appropriately licensed sound assets for:

- Lobby ambience
- Question countdown
- Answer submission
- Correct answer
- Incorrect answer
- Leaderboard reveal
- Final victory

Where practical, use Web Audio API synthesis for simple original sound effects.

Do not copy Kahoot's proprietary music or sound effects.

Respect browser autoplay restrictions.

Provide separate volume and mute controls for music and sound effects.

Persist the lecturer's audio preferences.

Optimize animations and audio for reliable performance on ordinary smartphones and laptops.

## 27. DATABASE ARCHITECTURE

Design a normalized relational database with appropriate indexes, relationships, and constraints.

Include entities equivalent to:

- Users
- Lecturers
- Courses
- Groups
- Students
- GroupMemberships
- Avatars
- Quizzes
- QuizVersions
- QuizAssignments
- Questions
- AnswerOptions
- GameSessions
- SessionParticipants
- StudentAnswers
- SessionResults
- Achievements
- StudentAchievements
- AuditLogs

Use stable identifiers.

Use appropriate foreign keys.

Enforce group ownership and participant membership.

Store a stable immutable quiz version or snapshot when a ranked session begins.

Editing a quiz later must not change historical reports or previously earned points.

Historical session results must be the authoritative basis of cumulative leaderboards.

Use transactions for finalizing sessions and storing results.

Ensure repeated finalization requests cannot create duplicate points.

Implement database indexes for frequently queried course, group, student, session, and leaderboard records.

Provide migrations and development seed scripts.

Use SQLite locally and document a tested or clearly specified PostgreSQL migration path for production.

## 28. SECURITY AND RELIABILITY

Implement:

- Secure lecturer authentication
- Password hashing
- Secure cookie configuration
- Protected routes
- Role-based authorization
- Group ownership verification
- Student identity verification
- Secure student access codes
- Secure session and reconnect tokens
- Server-side input validation
- WebSocket authorization
- Rate limiting
- Safe file uploads
- XSS protection
- CSRF protection where applicable
- Secure environment variables
- Database constraints
- Structured error handling
- Appropriate server logs

Never expose correct answers before the reveal phase.

Never allow students to submit their own scores.

Never expose another group's private student data.

Avoid leaking student access codes, credentials, or session tokens in logs.

Avoid exposing sensitive student data on public projector screens.

Do not include real secrets or production credentials in Git.

Create `.env.example` with documented configuration variables.

Include `.gitignore` rules for secrets, local databases, generated files, and uploaded private content.

Do not publicly deploy student information without explicit permission.

## 29. LOCAL NETWORK ACCESS AND PRODUCTION DEPLOYMENT

I need students to access QuizArena from their phones and laptops while I host games from my Mac.

The local development environment must support devices connected to the same Wi-Fi network.

Configure:

- Localhost access
- Local network access
- Appropriate host binding
- Correct API URLs
- Socket.IO connectivity
- Network-accessible join links
- QR code generation

Do not generate student join URLs pointing to localhost when students access the game from another device.

Where possible, use a same-origin development proxy to simplify API and WebSocket connectivity.

Provide:

- Lecturer dashboard URL
- Student joining URL
- Local network URL
- Network troubleshooting instructions
- macOS firewall instructions

Account for the possibility that classroom Wi-Fi networks isolate connected devices.

Document a production deployment strategy using:

- Public HTTPS domain
- WebSocket-compatible hosting
- PostgreSQL
- Persistent file storage
- Production environment variables
- Database migrations
- Database backups
- HTTPS configuration

The architecture should allow remote students to participate from different internet connections after production deployment.

Provide Docker configuration if useful.

Do not purchase hosting, register domains, create paid accounts, or publicly deploy without explicit permission.

## 30. DEVELOPMENT DEMO DATA

Create a realistic seed dataset using fictional student information only.

Seed all six official course categories:

1. AI Modern Software Developer
2. AI DevHack
3. AI UX/UI
4. AI Application Development
5. AI Graphic Design
6. AI

Create two fictional groups for each course.

Create approximately 10 to 15 fictional students per group.

Assign original characters to all demo students.

Include:

- One development-only demo lecturer
- Historical completed quiz sessions
- Populated group leaderboards
- Different student performance levels
- Student achievements
- Draft quizzes
- Published quizzes
- At least one ready-to-host quiz per course

Suggested sample quizzes:

### AI Modern Software Developer

Programming Fundamentals and AI-Assisted Development

### AI DevHack

AI-Powered Development and Debugging

### AI UX/UI

User Experience, Interface Design, and Prototyping

### AI Application Development

Application Architecture, APIs, and AI Integration

### AI Graphic Design

Color Theory, Typography, Composition, and AI Design Tools

### AI

Artificial Intelligence Fundamentals and Prompt Engineering

Each sample quiz should contain at least 10 meaningful, factually accurate questions with correct answers.

Use the official course pages as topic references when accessible.

Include both Armenian-language and English-language sample questions.

Clearly distinguish demo data from production data.

Make demo seeding optional and safe to rerun.

Never use real student names or personal information taken from external sources.

## 31. TESTING REQUIREMENTS

Do not consider the application complete until the mandatory workflows have been implemented and tested.

Write automated tests for:

- Lecturer authentication
- Course management
- Group creation
- Student management
- Student identity verification
- Quiz creation
- Quiz editing
- Quiz publishing
- Quiz assignment
- PIN generation
- Private room joining
- Duplicate participant prevention
- Real-time game synchronization
- Question timer expiration
- Answer submission
- Duplicate answer prevention
- Late answer prevention
- Correct answer protection
- Scoring accuracy
- Multiple-answer validation
- Session leaderboard ranking
- Final podium ranking
- Group leaderboard aggregation
- Cross-group isolation
- Reconnection
- Duplicate result prevention
- Quiz version preservation
- Session finalization
- Unauthorized access prevention

Use Playwright to simulate one lecturer and at least five independent students in separate browser contexts.

Test the following complete workflow:

1. Lecturer logs in.
2. Lecturer selects a course.
3. Lecturer selects a group.
4. Lecturer creates or selects a quiz.
5. Lecturer hosts the quiz.
6. A private game PIN is generated.
7. Five students independently join.
8. Their characters appear in the lobby.
9. Lecturer starts the game.
10. Students submit answers at different speeds.
11. The server calculates scores correctly.
12. Correct answers are revealed.
13. Top 3 rankings update after each question.
14. A student disconnects and reconnects.
15. Final podium displays accurate rankings.
16. Results are permanently saved.
17. The cumulative group Top 5 leaderboard updates.
18. The application restarts.
19. Historical scores remain available.

Test that quiz results from one group cannot affect another group, even when both groups belong to the same course.

Test that replaying a ranked quiz assignment does not accidentally duplicate cumulative points.

Also test unauthorized answer submissions, invalid PINs, and attempts to access another room.

Run:

- Type checking
- Linting
- Unit tests
- Integration tests
- End-to-end tests
- Production build

Inspect desktop and mobile interfaces using browser screenshots if available.

Fix broken routes, console errors, layout problems, and failed tests.

Never claim a test passed unless it was actually executed successfully.

## 32. REQUIRED PROJECT DELIVERABLES

The existing QuizArena workspace must contain:

- Complete frontend
- Complete backend
- Real-time multiplayer server
- Database schema
- Database migrations
- Seed data
- Original character assets
- Course visual assets
- Responsive design system
- Authentication system
- Automated tests
- `.env.example`
- `.gitignore`
- `README.md`
- `PROJECT_SPEC.md`
- `AGENTS.md`
- `PROGRESS.md`
- `ARCHITECTURE.md`
- Deployment documentation
- Useful npm scripts

Provide a simple command such as:

`npm run dev`

This command should start the necessary development services together.

Provide clear commands for:

- Dependency installation
- Database migration
- Development data seeding
- Development server
- Type checking
- Linting
- Tests
- Production build
- Production startup

Optionally create a convenient macOS launch script inside the project folder.

Document how to back up and restore the local database.

## 33. IMPLEMENTATION PHASES

Implement the project in the following order.

### Phase 1 — Foundation

- Workspace inspection
- Project architecture
- Git initialization
- Persistent project documentation
- Database schema
- Authentication
- Shared types
- Development environment

### Phase 2 — Academy Management

- Six official course categories
- Course pages
- Group management
- Student management
- Lecturer dashboard
- Development seed data

### Phase 3 — Quiz Creation

- Quiz library
- Professional quiz editor
- Question configuration
- Quiz validation
- Quiz assignments
- Immutable quiz versions

### Phase 4 — Multiplayer Foundation

- Socket.IO server
- Private rooms
- PIN generation
- Student identity verification
- Lobby
- Reconnection
- Original initial avatar system

### Phase 5 — Functional Gameplay

- Game state machine
- Synchronized timers
- Question presentation
- Answer submission
- Server-side scoring
- Answer reveal
- Answer distribution

### Phase 6 — Live Rankings

- Top 3 after every question
- Full session rankings
- Final winner podium
- Persistent quiz results

### Phase 7 — Permanent Leaderboards

- Independent group cumulative scoring
- Top 5 leaderboard
- Historical aggregation
- Duplicate scoring prevention
- Group isolation
- Date filters

### Phase 8 — Visual Quality

- Premium interface refinement
- Original character library
- Character animations
- Audio
- Gameplay transitions
- Confetti
- Responsive improvements
- Accessibility improvements

### Phase 9 — Analytics

- Quiz reports
- Student profiles
- Achievements
- Group analytics
- CSV exports

### Phase 10 — Verification and Launch

- Comprehensive testing
- Security review
- Multiplayer reliability testing
- Browser inspection
- Performance review
- Bug fixes
- Production build
- Documentation
- Local application launch

Complete the functional core before spending excessive resources on optional visual enhancements.

Every phase should leave the application in a coherent, working state.

Update `PROGRESS.md` and create a local Git checkpoint after successful milestones.

If execution limits prevent completion in one session, leave a clear, runnable checkpoint with precise next steps.

## 34. NON-NEGOTIABLE ACCEPTANCE CRITERIA

The following features must genuinely work:

- Lecturer login
- Six official course categories
- Unlimited configurable groups
- Permanent student identities
- Original randomly assigned student characters
- Quiz creation and editing
- Quiz assignment to specific groups
- Private six-digit game PINs
- QR-code joining
- Real-time multiplayer gameplay
- Synchronized question timers
- Server-authoritative scoring
- Correct answer reveals
- Animated Top 3 after every question
- Animated final winner podium
- Persistent historical quiz results
- Independent cumulative Top 5 leaderboard for every group
- Student reconnection
- Mobile student interface
- Classroom projector interface
- Local network connectivity
- Group score isolation
- Duplicate scoring prevention
- Reliable persistent database

Do not leave essential features as:

- TODO comments
- Fake buttons
- Placeholder APIs
- Hardcoded statistics
- Simulated multiplayer
- Client-only scoring
- Mock leaderboard data
- Nonfunctional forms

A beautiful frontend without working multiplayer and persistent results is not an acceptable deliverable.

## 35. FINAL EXECUTION INSTRUCTIONS

Begin implementing immediately.

Do not stop after producing an implementation plan.

Work directly inside my existing Desktop QuizArena project folder.

Use the available development tools to create files, install dependencies, execute commands, inspect interfaces, and verify functionality.

Make sensible implementation decisions autonomously.

Keep progress updates concise.

Investigate and fix errors before continuing.

Do not repeatedly ask me to approve ordinary implementation decisions.

Do not claim completion until the required features have been implemented and verified.

When implementation is complete, launch the application and provide a concise final report containing:

- Project folder location
- Technology stack
- Lecturer dashboard URL
- Student joining URL
- Local network URL
- Demo lecturer credentials
- Demo student joining instructions
- Implemented features
- Actual test results
- Known limitations
- Production deployment instructions

If some features remain incomplete, clearly identify them and document the exact next steps.

My final goal is to open QuizArena, select one of the six Picsart Academy courses, select the appropriate student group, create a quiz, generate a private game PIN, allow students to join from their devices, host an exciting real-time multiplayer quiz, see the current Top 3 after every question, celebrate the final winners, and automatically update the permanent cumulative Top 5 leaderboard for that specific group.

Build QuizArena as a real, polished, secure, reliable educational product that I can use every week.

Prioritize quality, functionality, data integrity, and efficient development.

Start implementation now.
## V1.1 local visual, gameplay and fair-play upgrade

V1.1 is developed and accepted on `feature/visual-gameplay-v1.1`. Verify with disposable SQLite or loopback PostgreSQL. Preserve the existing hosted service, production configuration and student data. Production publishing is a separate manual decision.

- Keep stable character IDs while replacing their artwork with locally stored dimensional characters. Provide six synchronized room themes, reduce-motion support, and participation, answer, ranking and winner reactions.
- Use per-student deterministic option permutations only when shuffle is enabled. Host and reports keep canonical order. Preserve color, symbol and stable ID across viewers, refreshes and reconnects. Boolean questions keep their natural order. Require explicit confirmation for all answer types. An unconfirmed choice at timeout counts as unanswered.
- Support a Code Challenge type with optional code choices, language selection, safe code display, line numbers, import and export. Apply the same scoring, answer privacy and immutable quiz version rules.
- Show authoritative streak milestones only after reveal. Persist bilingual achievement descriptions, rule version and supporting metrics with final results. Provide personal results and compact and fullscreen lecturer views. Keep constructive performance insights private.
- Provide revocable per-group QR shares for the existing cumulative rankings, with Top 5 or full rankings and an explicit owner opt-in. The public projection contains display names, avatar, rank, points and ranked participation only.
- Offer Off, Monitoring and Strict fair-play modes. Record only browser activity and connection signals, separate them from points, and give owners private live and historical reports. Treat signal durations as approximate and never infer misconduct.
- Verify 50 participants locally, preserve owner/room scoping and immutable historical scores, and check browser flows on both database adapters where available.

## V1.2 local visual and multimedia preview

- Keep the V1.2 preview and its fictional SQLite database isolated. Carry forward the approved C language option, English and Armenian support, existing themes, private PIN joins and lecturer-only management.
- Use consistently licensed local artwork across the character picker, live rooms and historical results. Keep the stored identities intact and render safe fallbacks.
- Support scored text, code, image and animated media with stable answer IDs, canonical colors and geometric symbols. Author media with accessible descriptions and captions. Store media durably with scoped reads and guarded imports.
- Treat Fun Poll votes as noncompetitive. Show aggregate results and separate poll-only completion. Preserve competitive scoring, achievements and eligibility.
- Verify the previous release upgrade on isolated SQLite and PostgreSQL, complete the local 50-participant mixed-media trial, and retain screenshots and verification results for owner review. Deployment is a separate manual decision.

## V1.3 local Fair Play and interactive learning

- Keep V1.2 rollback references and database snapshots. Run the isolated V1.3 preview and leave production decisions with the owner.
- Submit single-choice answers immediately and preserve explicit submission for multiple selections and structured questions. The server owns the deadline, first accepted submission and reveal.
- Provide portable, safely rendered Code Puzzle, Type the Answer and Match the Pairs formats. All three use established competitive scoring without partial points.
- Keep Fair Play activity private to lecturers and separate from grading. Model visibility, window focus and network interruptions as distinct signals. Scope copy deterrence and treat incomplete intervals as unknown.
- Preserve immutable quiz versions when copying from the Question Bank. Show source revisions, eligible and submitted denominators, and separate poll analytics.

## ByteRival local visual release

The ByteRival release applies the owner-approved Neural Network identity and Aurora Experience to the V1.3 application. Its visual acceptance criteria are original brand assets, System/Light/Dark, bilingual and responsive classroom workflows, and preserved character artwork. Existing functional criteria continue to apply to gameplay, authentication, privacy, data and historical results. [Local review](AURIQADE_LOCAL.md) and [controlled release](docs/PRODUCTION_RELEASE.md) record verification and the owner approval gate.
