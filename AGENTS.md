# Agent guide

Remaining conventions live in `.claude/skills/*/SKILL.md` (Prisma, commits,
decisions). The reasoning behind the architecture is in `DECISIONS.md`.

- TypeScript, no `any`. Code, comments and docs in English.
- `npm run lint` must pass. `npm test` runs end-to-end checks against a
  running stack (`make up background=yes`) and must pass on a fresh database.
- Money is exact: `NUMERIC(18, 2)` in the database, aggregated in SQL.
- Concurrency is handled in PostgreSQL (row locks), never in process memory:
  the app runs as two replicas behind round-robin nginx.
- Design decisions are logged in `DECISIONS.md` following the `decisions`
  skill; the rationale in it belongs to the owner.
