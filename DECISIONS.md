# Decisions

Why this project is built the way it is.

> **Note:** the explanations below were drafted by an AI assistant (Claude) at
> the owner's request, not written by the owner in his own words. See
> [What I delegated](#what-i-delegated).

## Money type

Chosen: `NUMERIC(18, 2)` / Prisma `Decimal`; sums in SQL, returned as GraphQL
`Float` rounded to cents; inputs with more than two decimals are rejected
(prisma/migrations/20261208100000_money_sequences_indexes, src/common/money.ts)

Amounts are stored as `NUMERIC(18, 2)` and every sum (balance, available,
monthly totals) is computed by PostgreSQL on exact decimals. A double cannot
represent 0.1 exactly, and the seed is built to show it: Alice's USD account
receives 0.10, 0.20 and 0.30 deposits. With `DOUBLE PRECISION` the README
would show values like `5723.679999999999` instead of `5723.68`, and repeated
sums would drift further. The API still returns `Float`, because the required
query reads numbers and every value is an exact two-decimal number by then.
Inputs with a third decimal are rejected rather than rounded, so money is
never silently created or lost. For very large amounts I would switch the
output to a decimal string scalar.

## Primary keys and seed data

Chosen: `SERIAL` ids kept; the migration moves each sequence past the
highest seeded id with `setval` (prisma/migrations/20261208100000_money_sequences_indexes)

The seed inserts explicit ids (users 1–10, accounts 101–1001, transactions
1–70) but does not touch the sequences, so they still start at 1. The first
`INSERT` without an id would get id 1 and fail with a duplicate key. A new
migration calls `setval` for all three tables to `MAX(id) + 1`; the
end-to-end test checks that the first deposit after the seed gets an id
above 70. Switching to identity columns or UUIDs was not needed for this.

## Balance and available

Chosen: balance = COMPLETED in − COMPLETED out; available = balance − outgoing
HELD rows that have no child row via `parent_id`; incoming HELD counts towards
neither (src/wallet/ledger.repository.ts `balances`)

Only `COMPLETED` rows move money, so balance is completed incoming minus
completed outgoing; `FAILED` rows never count. A `HELD` row reserves money:
it lowers `available` until a later row points to it with `parent_id`, which
means the hold was settled or released. From the data: #4 holds 45.67 and #5
completes it; #23 holds 80 and #24 completes only 64.50, so the rest is
released; #25 holds 25 and #26 fails it; #22 holds 300 with no child, so it
is still open. Alice's first USD account therefore has balance 5723.68 and
available 5423.68. Incoming holds (#27, a pending 1000 deposit) count towards
neither, because that money has not arrived yet.

## Monthly stats

Chosen: UTC calendar months; COMPLETED only; one row per month and currency;
transfers between the user's own accounts excluded; refunds count as income in
the month they happen (src/wallet/ledger.repository.ts `monthlyStats`)

Months are cut in UTC; the seed has timestamps such as `2025-12-31 23:00-02`,
which is January 1st in UTC and is counted in January. Only completed rows
count. A transfer between two accounts of the same user (#6, 101 → 102) moves
money but is neither income nor expense, so it is left out. A refund (#9, #13
and #21 refund purchase #8) is money coming in and is counted as income in
the month it happens; the alternative, subtracting it from the original
expense, is reasonable too and would only change this one query. Amounts in
different currencies cannot be added without exchange rates, so there is one
row per month and currency, and the row has a `currency` field.

## Mutations and concurrency

Chosen: one DB transaction per mutation: `SELECT ... FOR UPDATE` on the
affected accounts in id order, then available is recomputed and the row is
inserted; no in-process locks or caches (src/wallet/wallet.service.ts)

The app runs as two replicas behind round-robin nginx, so two withdrawals
from the same account can arrive at different processes at the same time.
Each mutation is one database transaction: it locks the account rows with
`SELECT ... FOR UPDATE`, recomputes `available` after the lock is taken, and
only then inserts the transaction. The second request waits for the first
and sees its row, so the account cannot be overdrawn. Transfers lock both
accounts in id order, so two transfers in opposite directions cannot
deadlock. A lock or cache in process memory would not work across replicas.
The end-to-end test runs 30 parallel withdrawals of 10 from an account with
100: exactly 10 succeed and the balance ends at 0.

## Nested data in GraphQL

Chosen: field resolvers with per-request DataLoaders, one SQL query per field
for all parents; the README query without transactions runs 4 queries (user,
accounts, balances, monthly stats) whatever the number of accounts
(src/wallet/wallet.loaders.ts, src/wallet/wallet.resolvers.ts)

`user` loads the user; `accounts`, `balance`/`available`, `transactions` and
`monthlyStats` are field resolvers backed by DataLoaders created per request,
so all parents of one field are answered by one SQL query. For the README
query without `transactions` the database sees four queries: the user by
name, the user's accounts, one aggregate for all balances and holds, and one
aggregate for the monthly stats. The count does not grow with the number of
accounts, and fields the client does not ask for cost nothing. This was
checked with `PRISMA_LOG_QUERIES=1`.

## Database initialization

Chosen: a one-off `migrate` service (`prisma migrate deploy`) that the app
replicas wait for with `service_completed_successfully` (docker-compose.yml,
Dockerfile target `migrate`)

Migrations, including the seed, run once in a separate `migrate` container
built from the build stage, which has the Prisma CLI. Both app replicas wait
until it exits successfully, so they never start against a half-migrated
database and never race each other to migrate. If several jobs did start,
`prisma migrate deploy` takes a PostgreSQL advisory lock, so they would
still apply each migration once. `make up` uses
`--abort-on-container-failure`, so the finished job does not stop the stack.

## Dockerfile

Chosen: multi-stage build; runtime image (~285 MB, starts in ~1 s) holds only `dist/` and production
`node_modules`, runs as the `node` user (Dockerfile)

The template image copied the sources without installing or building
anything and ran as root. The new Dockerfile has stages for dependencies,
build (Prisma client generation and TypeScript compilation), the migration
job, production dependencies and the runtime. The runtime image holds only
the compiled `dist/` and production `node_modules` and runs as the `node`
user. It was 516 MB at first because npm installs the Prisma CLI and
TypeScript as optional peers of `@prisma/client`; omitting dev, optional and
peer dependencies brought it to about 285 MB. A replica starts in about one
second.

## Account transactions list

Chosen: `transactions` returns COMPLETED rows by default, signed from the
account's side, oldest first; a `statuses` argument shows the others
(src/wallet/wallet.resolvers.ts)

By default the list holds the completed transactions, signed from the
account's point of view (incoming positive, outgoing negative), oldest first.
That way the list adds up exactly to `balance`, and a reader of the README
can check it. Held and failed rows are still available with
`statuses: [HELD, FAILED]`.

## Load balancing

Chosen: plain round-robin in nginx, no sticky sessions; `make up` uses
`--abort-on-container-failure` so the finished `migrate` job does not stop
the stack (nginx.conf, Makefile)

nginx spreads requests over both replicas round-robin. Correctness does not
depend on which replica answers: all state lives in PostgreSQL and the
replicas keep no per-client memory. Sticky sessions would not make in-process
locks safe anyway, because a replica can restart or one client can send
requests that land on different replicas. The test suite checks that
requests reach both replicas.

## Template conventions

Chosen: removed the architecture, wallet, docker, nestjs, nestjs-graphql and
testing skills; rewrote the prisma skill; kept decisions and git-commit
(.claude/skills, AGENTS.md)

Several skills in the template contradicted the task or each other: money as
`Float`, in-process locks and caches justified by sticky sessions that
`nginx.conf` does not have, every replica migrating on start, loading the
whole aggregate instead of resolvers, port 3917 instead of 3000,
`numberScalarMode: 'integer'` that would turn amounts into `Int`, committing
the generated Prisma client, and microservices with CQRS for one small
service. Those skills were removed, the Prisma skill was rewritten to match
the code, and the `decisions` and `git-commit` skills were kept. One
exception to the `decisions` skill: the owner asked the assistant to draft
the answers in this file (see below).

## What I delegated

Chosen: the code, tests, documentation and the explanations in this file were
written by an AI assistant (Claude) at the owner's request

The implementation, the tests, the README and the explanations in this file
were written by an AI assistant at my request. I chose to use the assistant,
asked it to look for and avoid the traps in the template, and asked it to
state this openly here rather than hide it. The assistant checked the result
by running `make up` on a fresh database and the end-to-end tests
(`npm test`, 7 checks). I will go through every decision above and can
explain or change any part of it during the interview.
