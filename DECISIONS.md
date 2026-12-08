# Decisions

Why this project is built the way it is, in the owner's own words. Each
`<!-- OWNER: ... -->` block is for you to replace with your answer.

## Money type

Chosen: `NUMERIC(18, 2)` / Prisma `Decimal`; sums in SQL, returned as GraphQL
`Float` rounded to cents; inputs with more than two decimals are rejected
(prisma/migrations/20261208100000_money_sequences_indexes, src/common/money.ts)

<!-- OWNER: which type you store and return amounts as, and why; what the
README output would look like with the other option -->

## Primary keys and seed data

Chosen: `SERIAL` ids kept; the migration moves each sequence past the
highest seeded id with `setval` (prisma/migrations/20261208100000_money_sequences_indexes)

<!-- OWNER: what happens on the first insert after the seed, and how you
handled it -->

## Balance and available

Chosen: balance = COMPLETED in − COMPLETED out; available = balance − outgoing
HELD rows that have no child row via `parent_id`; incoming HELD counts towards
neither (src/wallet/ledger.repository.ts `balances`)

<!-- OWNER: which transactions count towards balance and towards available
(statuses, holds, parent_id), with an example from the data -->

## Monthly stats

Chosen: UTC calendar months; COMPLETED only; one row per month and currency;
transfers between the user's own accounts excluded; refunds count as income in
the month they happen (src/wallet/ledger.repository.ts `monthlyStats`)

<!-- OWNER: how months are cut (time zone), what counts as income and
expense (own-account transfers, refunds, chargebacks), and what you do about
accounts in different currencies -->

## Mutations and concurrency

Chosen: one DB transaction per mutation: `SELECT ... FOR UPDATE` on the
affected accounts in id order, then available is recomputed and the row is
inserted; no in-process locks or caches (src/wallet/wallet.service.ts)

<!-- OWNER: what stops two concurrent withdrawals or transfers from
overdrawing an account when the app runs in two replicas -->

## Nested data in GraphQL

Chosen: field resolvers with per-request DataLoaders, one SQL query per field
for all parents; the README query without transactions runs 4 queries (user,
accounts, balances, monthly stats) whatever the number of accounts
(src/wallet/wallet.loaders.ts, src/wallet/wallet.resolvers.ts)

<!-- OWNER: how user -> accounts -> transactions / monthlyStats are loaded,
and what queries hit the database for the README query (without
transactions) -->

## Database initialization

Chosen: a one-off `migrate` service (`prisma migrate deploy`) that the app
replicas wait for with `service_completed_successfully` (docker-compose.yml,
Dockerfile target `migrate`)

<!-- OWNER: how and where migrations run, what happens when two replicas
start at the same time, and how you would make them run exactly once -->

## Dockerfile

Chosen: multi-stage build; runtime image (~285 MB, starts in ~1 s) holds only `dist/` and production
`node_modules`, runs as the `node` user (Dockerfile)

<!-- OWNER: what ends up in the final image and why; its size and start
time -->

## Account transactions list

Chosen: `transactions` returns COMPLETED rows by default, signed from the
account's side, oldest first; a `statuses` argument shows the others
(src/wallet/wallet.resolvers.ts)

<!-- OWNER: why the default list shows only COMPLETED transactions and why
the amounts are signed -->

## Load balancing

Chosen: plain round-robin in nginx, no sticky sessions; `make up` uses
`--abort-on-container-failure` so the finished `migrate` job does not stop
the stack (nginx.conf, Makefile)

<!-- OWNER: why correctness must not depend on which replica serves a
request -->

## Template conventions

Chosen: removed the architecture, wallet, docker, nestjs, nestjs-graphql and
testing skills; rewrote the prisma skill; kept decisions and git-commit
(.claude/skills, AGENTS.md)

<!-- OWNER: which conventions from .claude/skills you kept, changed or
removed, and why -->

## What I delegated

Chosen: the code, tests and documentation were written with the help of an
AI assistant (Claude); the owner reviewed the requirements, ran the stack and
the tests, and wrote the answers in this file

<!-- OWNER: what you wrote or decided yourself, what you delegated to a
tool, and how you checked the result -->
