import { Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import { TransactionStatus } from '../generated/prisma/enums.js';
import { parseAmount, toNumber } from '../common/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Db, LedgerRepository } from './ledger.repository.js';
import { Transaction } from './wallet.models.js';

type TxRecord = {
  id: number;
  accountFromId: number | null;
  accountToId: number | null;
  amount: Prisma.Decimal;
  status: TransactionStatus;
  createdAt: Date;
};

function fail(message: string, code: string): never {
  throw new GraphQLError(message, { extensions: { code } });
}

/**
 * Deposit, withdrawal and transfer. Each runs in one database transaction that
 * first takes a row lock on the affected accounts (SELECT ... FOR UPDATE), then
 * recomputes the available amount and inserts the ledger row. The lock lives in
 * PostgreSQL, so it holds no matter how many app replicas are running.
 */
@Injectable()
export class WalletService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: LedgerRepository,
  ) {}

  deposit(accountId: number, rawAmount: number): Promise<Transaction> {
    const amount = parseAmount(rawAmount);
    return this.run(async (tx) => {
      await this.lock(tx, [accountId]);
      return tx.transaction.create({
        data: {
          accountToId: accountId,
          amount,
          status: TransactionStatus.COMPLETED,
        },
      });
    });
  }

  withdraw(accountId: number, rawAmount: number): Promise<Transaction> {
    const amount = parseAmount(rawAmount);
    return this.run(async (tx) => {
      await this.lock(tx, [accountId]);
      await this.ensureAvailable(tx, accountId, amount);
      return tx.transaction.create({
        data: {
          accountFromId: accountId,
          amount,
          status: TransactionStatus.COMPLETED,
        },
      });
    });
  }

  transfer(
    fromAccountId: number,
    toAccountId: number,
    rawAmount: number,
  ): Promise<Transaction> {
    const amount = parseAmount(rawAmount);
    if (fromAccountId === toAccountId)
      fail('Cannot transfer to the same account', 'SAME_ACCOUNT');
    return this.run(async (tx) => {
      const accounts = await this.lock(tx, [fromAccountId, toAccountId]);
      const [a, b] = accounts;
      if (a.currency !== b.currency) {
        fail(
          `Currency mismatch: ${a.currency.trim()} vs ${b.currency.trim()}`,
          'CURRENCY_MISMATCH',
        );
      }
      await this.ensureAvailable(tx, fromAccountId, amount);
      return tx.transaction.create({
        data: {
          accountFromId: fromAccountId,
          accountToId: toAccountId,
          amount,
          status: TransactionStatus.COMPLETED,
        },
      });
    });
  }

  private async run(
    work: (tx: Prisma.TransactionClient) => Promise<TxRecord>,
  ): Promise<Transaction> {
    const row = await this.prisma.$transaction(work, { timeout: 10_000 });
    return { ...row, amount: toNumber(row.amount) };
  }

  private async lock(tx: Db, accountIds: number[]) {
    const rows = await this.repo.lockAccounts(tx, accountIds);
    const found = new Set(rows.map((r) => r.id));
    const missing = accountIds.filter((id) => !found.has(id));
    if (missing.length)
      fail(`Account not found: ${missing.join(', ')}`, 'ACCOUNT_NOT_FOUND');
    return rows;
  }

  private async ensureAvailable(
    tx: Db,
    accountId: number,
    amount: Prisma.Decimal,
  ) {
    const [row] = await this.repo.balances([accountId], tx);
    const available = new Prisma.Decimal(row?.balance ?? 0).minus(
      row?.held ?? 0,
    );
    if (available.lessThan(amount)) {
      fail(
        `Insufficient funds: available ${available.toFixed(2)}, requested ${amount.toFixed(2)}`,
        'INSUFFICIENT_FUNDS',
      );
    }
  }
}
