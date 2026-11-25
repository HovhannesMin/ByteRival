# Architecture

QuizArena is a single Node process with an Express API and Socket.IO, a React/Vite frontend, and a local SQLite database. Node's built-in SQLite driver avoids native dependency builds on the host. SQL migrations create tables and enforce constraints. A Vite proxy keeps HTTP and sockets same-origin in development.

The game engine stores phase, timing, frozen quiz content, participants and answers in SQLite. Timed phases resume from persisted deadlines on restart. The host sees only presentation data on the arena screen. Each socket is authorized for a single room and each player receives a personalized state. The server computes scores and closes/finalizes sessions transactionally. Group totals select the first eligible completed ranked attempt per assignment and student.

Browser sessions use opaque hashed tokens in HttpOnly cookies. Staff passwords use salted scrypt and high-entropy student codes are stored as digests. No secrets or private records belong in Git.
