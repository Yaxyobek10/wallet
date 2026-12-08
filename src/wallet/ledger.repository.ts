import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { TransactionStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Anything that can run queries: the service itself or an interactive transaction. */
export type Db = Pick<PrismaService, '$queryRaw'>;

export interface BalanceRow {
  accountId: number;
  /** COMPLETED incoming minus COMPLETED outgoing. */
  balance: Prisma.Decimal;
  /** Outgoing HELD transactions that no later transaction settled or released. */
  held: Prisma.Decimal;
}

export interface MonthlyStatRow {
  userId: number;
  month: string;
  currency: string;
  income: Prisma.Decimal;
  expense: Prisma.Decimal;
  count: number;
}

export interface AccountTransactionRow {
  id: number;
  accountId: number;
  amount: Prisma.Decimal;
  status: TransactionStatus;
  createdAt: Date;
  counterpartyAccountId: number | null;
  parentId: number | null;
}

/**
 * All money arithmetic happens in PostgreSQL on NUMERIC, so sums are exact.
 * Every method takes a list of ids and answers for all of them in one query,
 * which is what the DataLoaders batch into.
 */
@Injectable()
export class LedgerRepository {
  constructor(private readonly prisma: PrismaService) {}

  findUsersByName(name: string) {
    // Exact, case-sensitive match: "Alice", "alice" and "Alice Jr" are different users.
    return this.prisma.user.findMany({
      where: { name },
      orderBy: { id: 'asc' },
      take: 2,
    });
  }

  accountsByUserIds(userIds: readonly number[]) {
    return this.prisma.account.findMany({
      where: { userId: { in: [...userIds] } },
      orderBy: { id: 'asc' },
    });
  }

  balances(
    accountIds: readonly number[],
    db: Db = this.prisma,
  ): Promise<BalanceRow[]> {
    return db.$queryRaw<BalanceRow[]>`
      SELECT a.id AS "accountId",
             COALESCE(i.total, 0) - COALESCE(o.total, 0) AS balance,
             COALESCE(h.total, 0) AS held
      FROM accounts a
      LEFT JOIN LATERAL (
        SELECT SUM(t.amount) AS total FROM transactions t
        WHERE t.account_to = a.id AND t.status = 'COMPLETED'
      ) i ON true
      LEFT JOIN LATERAL (
        SELECT SUM(t.amount) AS total FROM transactions t
        WHERE t.account_from = a.id AND t.status = 'COMPLETED'
      ) o ON true
      LEFT JOIN LATERAL (
        SELECT SUM(t.amount) AS total FROM transactions t
        WHERE t.account_from = a.id AND t.status = 'HELD'
          AND NOT EXISTS (SELECT 1 FROM transactions c WHERE c.parent_id = t.id)
      ) h ON true
      WHERE a.id = ANY(${[...accountIds]}::int[])`;
  }

  transactions(
    accountIds: readonly number[],
    statuses: readonly TransactionStatus[],
  ): Promise<AccountTransactionRow[]> {
    const ids = [...accountIds];
    const st = [...statuses];
    // One row per (transaction, account side), signed from that account's point of view.
    return this.prisma.$queryRaw<AccountTransactionRow[]>`
      SELECT t.id, t.account_to AS "accountId", t.amount, t.status,
             t.created_at AS "createdAt", t.account_from AS "counterpartyAccountId", t.parent_id AS "parentId"
      FROM transactions t
      WHERE t.account_to = ANY(${ids}::int[]) AND t.status::text = ANY(${st}::text[])
      UNION ALL
      SELECT t.id, t.account_from, -t.amount, t.status,
             t.created_at, t.account_to, t.parent_id
      FROM transactions t
      WHERE t.account_from = ANY(${ids}::int[]) AND t.status::text = ANY(${st}::text[])
      ORDER BY "createdAt", id`;
  }

  /**
   * Income and expense per user, UTC calendar month and currency.
   * Only COMPLETED transactions count; transfers between two accounts of the
   * same user are moves, not income or expense, and are left out. A refund is
   * money coming in, so it counts as income in the month it happened.
   */
  monthlyStats(userIds: readonly number[]): Promise<MonthlyStatRow[]> {
    const ids = [...userIds];
    return this.prisma.$queryRaw<MonthlyStatRow[]>`
      WITH legs AS (
        SELECT ato.user_id, ato.currency, t.amount AS income, 0::numeric AS expense, t.created_at
        FROM transactions t
        JOIN accounts ato ON ato.id = t.account_to
        LEFT JOIN accounts afrom ON afrom.id = t.account_from
        WHERE t.status = 'COMPLETED' AND ato.user_id = ANY(${ids}::int[])
          AND (afrom.user_id IS NULL OR afrom.user_id <> ato.user_id)
        UNION ALL
        SELECT afrom.user_id, afrom.currency, 0::numeric, t.amount, t.created_at
        FROM transactions t
        JOIN accounts afrom ON afrom.id = t.account_from
        LEFT JOIN accounts ato ON ato.id = t.account_to
        WHERE t.status = 'COMPLETED' AND afrom.user_id = ANY(${ids}::int[])
          AND (ato.user_id IS NULL OR ato.user_id <> afrom.user_id)
      )
      SELECT user_id AS "userId",
             to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month,
             currency,
             SUM(income) AS income,
             SUM(expense) AS expense,
             COUNT(*)::int AS count
      FROM legs
      GROUP BY 1, 2, 3
      ORDER BY 1, 2, 3`;
  }

  /**
   * Locks the given accounts (in id order, so two transfers in opposite
   * directions cannot deadlock) for the rest of the database transaction.
   */
  lockAccounts(db: Db, accountIds: readonly number[]) {
    const ids = [...new Set(accountIds)].sort((a, b) => a - b);
    return db.$queryRaw<{ id: number; currency: string }[]>`
      SELECT id, currency FROM accounts WHERE id = ANY(${ids}::int[]) ORDER BY id FOR UPDATE`;
  }
}
