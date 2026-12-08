---
name: prisma
description: Prisma conventions for this project. Use when changing prisma/schema.prisma, adding migrations, or touching the generated client.
---

# Prisma

- The client is generated into `src/generated/prisma` and is not committed
  (it is in `.gitignore`); the Dockerfile runs `prisma generate` in the build
  stage, so the image always matches the schema in the same commit.
- Schema and data changes are both Prisma migrations under
  `prisma/migrations/`; there is no separate seed script.
- Never edit a migration that has already been applied; add a new one.
- Money columns are `Decimal @db.Decimal(18, 2)`; sums and balances are
  computed in SQL on `NUMERIC`, never on JS numbers.
