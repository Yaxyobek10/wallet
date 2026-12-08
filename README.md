# Wallet

Backend for a wallet: NestJS + Prisma + GraphQL + PostgreSQL, two app
replicas behind nginx.

## Run

```sh
make up                    # build and start; Ctrl+C stops
make up background=yes     # start in the background, wait until healthy
make down                  # stop and remove containers and volumes
```

`docker compose up --build` works too. Start order: `db` → `migrate`
(applies all migrations, including the seed, then exits) → two `app`
replicas (healthcheck `GET /health`) → `nginx` on
[http://localhost:3000/graphql](http://localhost:3000/graphql).

## API

```graphql
type Query {
  user(name: String!): User          # exact, case-sensitive name
}

type Mutation {
  deposit(accountId: Int!, amount: Float!): Transaction!
  withdraw(accountId: Int!, amount: Float!): Transaction!
  transfer(fromAccountId: Int!, toAccountId: Int!, amount: Float!): Transaction!
}
```

- Amounts are positive, with at most two decimals; they are stored as
  `NUMERIC(18, 2)` and all sums are computed in PostgreSQL.
- `balance` = COMPLETED incoming − COMPLETED outgoing.
- `available` = `balance` − outgoing `HELD` transactions that no later
  transaction (by `parent_id`) settled or released.
- `withdraw` and `transfer` check `available`; `transfer` needs both accounts
  in the same currency.
- `transactions` lists COMPLETED transactions oldest first, signed from the
  account's side (incoming +, outgoing −), so they add up to `balance`;
  pass `statuses: [HELD, FAILED, ...]` to see others.
- `monthlyStats` has one row per UTC calendar month **and currency**
  (add `currency` to the selection to tell them apart). Transfers between a
  user's own accounts are not income or expense.
- Errors carry `extensions.code`: `INVALID_AMOUNT`, `ACCOUNT_NOT_FOUND`,
  `INSUFFICIENT_FUNDS`, `CURRENCY_MISMATCH`, `SAME_ACCOUNT`, `AMBIGUOUS_USER`.

Example:

```graphql
mutation { transfer(fromAccountId: 101, toAccountId: 301, amount: 10.5) { id amount status } }
```

## Tests

```sh
make up background=yes
npm ci && npm test          # end-to-end checks against http://localhost:3000
```

`npm test` checks that requests reach both replicas, that 30 parallel
withdrawals never overdraw an account, that opposite transfers do not
deadlock, cent-exact sums, error codes and the case-sensitive user lookup.
It changes data, so run it on a fresh database (`make up` recreates it).

## Query.user results

Run on a fresh database with:

```graphql
query {
  user(name: "Alice") {
    name
    accounts {
      currency
      balance
      available
      transactions { amount createdAt }
    }
    monthlyStats {
      month
      income
      expense
      count
    }
  }
}
```

### Alice

```json
{
    "data": {
        "user": {
            "name": "Alice",
            "accounts": [
                {
                    "currency": "USD",
                    "balance": 5723.68,
                    "available": 5423.68,
                    "transactions": [
                        {
                            "amount": 2500.1,
                            "createdAt": "2025-12-15T09:00:00.000Z"
                        },
                        {
                            "amount": 0.1,
                            "createdAt": "2026-01-02T10:00:00.000Z"
                        },
                        {
                            "amount": 0.2,
                            "createdAt": "2026-01-02T10:05:00.000Z"
                        },
                        {
                            "amount": -45.67,
                            "createdAt": "2026-01-06T03:00:00.000Z"
                        },
                        {
                            "amount": -1000,
                            "createdAt": "2026-01-10T12:00:00.000Z"
                        },
                        {
                            "amount": 2500.1,
                            "createdAt": "2026-01-15T09:00:00.000Z"
                        },
                        {
                            "amount": -199.99,
                            "createdAt": "2026-01-20T14:00:00.000Z"
                        },
                        {
                            "amount": 50,
                            "createdAt": "2026-01-25T11:00:00.000Z"
                        },
                        {
                            "amount": -20,
                            "createdAt": "2026-01-31T23:59:59.999Z"
                        },
                        {
                            "amount": 0.3,
                            "createdAt": "2026-02-01T00:00:00.000Z"
                        },
                        {
                            "amount": -12.34,
                            "createdAt": "2026-02-01T04:30:00.000Z"
                        },
                        {
                            "amount": 49.99,
                            "createdAt": "2026-02-03T11:00:00.000Z"
                        },
                        {
                            "amount": -33.33,
                            "createdAt": "2026-02-10T10:00:00.000Z"
                        },
                        {
                            "amount": -33.33,
                            "createdAt": "2026-02-11T10:00:00.000Z"
                        },
                        {
                            "amount": -33.33,
                            "createdAt": "2026-02-12T10:00:00.000Z"
                        },
                        {
                            "amount": 75.25,
                            "createdAt": "2026-02-15T10:00:00.000Z"
                        },
                        {
                            "amount": -1100,
                            "createdAt": "2026-02-20T12:00:00.000Z"
                        },
                        {
                            "amount": 100,
                            "createdAt": "2026-02-28T22:00:00.000Z"
                        },
                        {
                            "amount": -64.5,
                            "createdAt": "2026-03-07T10:00:00.000Z"
                        },
                        {
                            "amount": 2500.1,
                            "createdAt": "2026-03-12T09:00:00.000Z"
                        },
                        {
                            "amount": 500,
                            "createdAt": "2026-03-20T12:00:00.000Z"
                        },
                        {
                            "amount": -9.97,
                            "createdAt": "2026-12-01T08:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "USD",
                    "balance": 501.23,
                    "available": 301.23,
                    "transactions": [
                        {
                            "amount": 1000,
                            "createdAt": "2026-01-10T12:00:00.000Z"
                        },
                        {
                            "amount": 1.23,
                            "createdAt": "2026-02-01T00:00:01.000Z"
                        },
                        {
                            "amount": -500,
                            "createdAt": "2026-03-20T12:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "EUR",
                    "balance": 972.62,
                    "available": 972.62,
                    "transactions": [
                        {
                            "amount": 1012,
                            "createdAt": "2026-02-20T12:00:00.000Z"
                        },
                        {
                            "amount": -19.99,
                            "createdAt": "2026-02-22T10:00:00.000Z"
                        },
                        {
                            "amount": -19.99,
                            "createdAt": "2026-02-23T10:00:00.000Z"
                        },
                        {
                            "amount": -19.99,
                            "createdAt": "2026-02-24T10:00:00.000Z"
                        },
                        {
                            "amount": 19.99,
                            "createdAt": "2026-03-03T10:00:00.000Z"
                        },
                        {
                            "amount": 0.7,
                            "createdAt": "2026-03-25T10:00:00.000Z"
                        },
                        {
                            "amount": -0.1,
                            "createdAt": "2026-03-26T10:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "GBP",
                    "balance": 0,
                    "available": 0,
                    "transactions": []
                }
            ],
            "monthlyStats": [
                {
                    "month": "2025-12",
                    "income": 2500.1,
                    "expense": 0,
                    "count": 1
                },
                {
                    "month": "2026-01",
                    "income": 2550.4,
                    "expense": 265.66,
                    "count": 7
                },
                {
                    "month": "2026-02",
                    "income": 1012,
                    "expense": 59.97,
                    "count": 4
                },
                {
                    "month": "2026-02",
                    "income": 226.77,
                    "expense": 1212.33,
                    "count": 10
                },
                {
                    "month": "2026-03",
                    "income": 20.69,
                    "expense": 0.1,
                    "count": 3
                },
                {
                    "month": "2026-03",
                    "income": 2500.1,
                    "expense": 64.5,
                    "count": 2
                },
                {
                    "month": "2026-12",
                    "income": 0,
                    "expense": 9.97,
                    "count": 1
                }
            ]
        }
    }
}
```

### Bob

```json
{
    "data": {
        "user": {
            "name": "Bob",
            "accounts": [
                {
                    "currency": "USD",
                    "balance": 620.57,
                    "available": 560.57,
                    "transactions": [
                        {
                            "amount": 1800,
                            "createdAt": "2026-01-15T09:00:00.000Z"
                        },
                        {
                            "amount": -250,
                            "createdAt": "2026-01-20T10:00:00.000Z"
                        },
                        {
                            "amount": 125,
                            "createdAt": "2026-02-02T10:00:00.000Z"
                        },
                        {
                            "amount": -75.25,
                            "createdAt": "2026-02-15T10:00:00.000Z"
                        },
                        {
                            "amount": -500,
                            "createdAt": "2026-02-18T12:00:00.000Z"
                        },
                        {
                            "amount": -88.88,
                            "createdAt": "2026-03-01T07:59:59.999Z"
                        },
                        {
                            "amount": -400,
                            "createdAt": "2026-03-10T10:00:00.000Z"
                        },
                        {
                            "amount": -0.1,
                            "createdAt": "2026-03-15T10:00:00.000Z"
                        },
                        {
                            "amount": -0.1,
                            "createdAt": "2026-03-16T10:00:00.000Z"
                        },
                        {
                            "amount": -0.1,
                            "createdAt": "2026-03-17T10:00:00.000Z"
                        },
                        {
                            "amount": 10,
                            "createdAt": "2026-03-19T10:00:00.000Z"
                        },
                        {
                            "amount": 400,
                            "createdAt": "2026-04-05T10:00:00.000Z"
                        },
                        {
                            "amount": -400,
                            "createdAt": "2026-04-20T10:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "EUR",
                    "balance": 309.4,
                    "available": 309.4,
                    "transactions": [
                        {
                            "amount": 460,
                            "createdAt": "2026-02-18T12:00:00.000Z"
                        },
                        {
                            "amount": -200,
                            "createdAt": "2026-02-19T10:00:00.000Z"
                        },
                        {
                            "amount": 50,
                            "createdAt": "2026-03-01T10:00:00.000Z"
                        },
                        {
                            "amount": -0.7,
                            "createdAt": "2026-03-25T10:00:00.000Z"
                        },
                        {
                            "amount": 0.1,
                            "createdAt": "2026-03-26T10:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "EUR",
                    "balance": 150,
                    "available": 116.67,
                    "transactions": [
                        {
                            "amount": 200,
                            "createdAt": "2026-02-19T10:00:00.000Z"
                        },
                        {
                            "amount": -50,
                            "createdAt": "2026-03-01T10:00:00.000Z"
                        }
                    ]
                }
            ],
            "monthlyStats": [
                {
                    "month": "2026-01",
                    "income": 1800,
                    "expense": 250,
                    "count": 2
                },
                {
                    "month": "2026-02",
                    "income": 460,
                    "expense": 0,
                    "count": 1
                },
                {
                    "month": "2026-02",
                    "income": 125,
                    "expense": 575.25,
                    "count": 3
                },
                {
                    "month": "2026-03",
                    "income": 0.1,
                    "expense": 0.7,
                    "count": 2
                },
                {
                    "month": "2026-03",
                    "income": 10,
                    "expense": 489.18,
                    "count": 6
                },
                {
                    "month": "2026-04",
                    "income": 400,
                    "expense": 400,
                    "count": 2
                }
            ]
        }
    }
}
```

### Charlie

```json
{
    "data": {
        "user": {
            "name": "Charlie",
            "accounts": [
                {
                    "currency": "USD",
                    "balance": 1047.23,
                    "available": 1047.23,
                    "transactions": [
                        {
                            "amount": 1000,
                            "createdAt": "2026-01-01T01:00:00.000Z"
                        },
                        {
                            "amount": 250,
                            "createdAt": "2026-01-20T10:00:00.000Z"
                        },
                        {
                            "amount": -77.77,
                            "createdAt": "2026-01-22T10:00:00.000Z"
                        },
                        {
                            "amount": -125,
                            "createdAt": "2026-02-02T10:00:00.000Z"
                        },
                        {
                            "amount": -120,
                            "createdAt": "2026-02-06T10:00:00.000Z"
                        },
                        {
                            "amount": 120,
                            "createdAt": "2026-03-02T10:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "GBP",
                    "balance": 0,
                    "available": 0,
                    "transactions": []
                }
            ],
            "monthlyStats": [
                {
                    "month": "2026-01",
                    "income": 1250,
                    "expense": 77.77,
                    "count": 3
                },
                {
                    "month": "2026-02",
                    "income": 0,
                    "expense": 245,
                    "count": 2
                },
                {
                    "month": "2026-03",
                    "income": 120,
                    "expense": 0,
                    "count": 1
                }
            ]
        }
    }
}
```
