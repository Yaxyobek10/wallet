import DataLoader from 'dataloader';
import { TransactionStatus } from '../generated/prisma/enums.js';
import { toNumber } from '../common/money.js';
import { Account, AccountTransaction, MonthlyStat } from './wallet.models.js';
import { BalanceRow, LedgerRepository } from './ledger.repository.js';

function group<K, V>(rows: V[], key: (row: V) => K): Map<K, V[]> {
  const map = new Map<K, V[]>();
  for (const row of rows) {
    const k = key(row);
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}

/**
 * Per-request loaders: every field that needs the database for many parents
 * at once (accounts of a user, balance of an account, ...) is batched into a
 * single query per field, whatever the shape of the GraphQL query.
 */
export class WalletLoaders {
  readonly accountsByUser = new DataLoader<number, Account[]>(
    async (userIds) => {
      const rows = await this.repo.accountsByUserIds(userIds);
      const byUser = group(rows, (a) => a.userId);
      return userIds.map((id) => byUser.get(id) ?? []);
    },
  );

  readonly balances = new DataLoader<number, BalanceRow | undefined>(
    async (accountIds) => {
      const rows = await this.repo.balances(accountIds);
      const byId = new Map(rows.map((r) => [r.accountId, r]));
      return accountIds.map((id) => byId.get(id));
    },
  );

  readonly monthlyStats = new DataLoader<number, MonthlyStat[]>(
    async (userIds) => {
      const rows = await this.repo.monthlyStats(userIds);
      const byUser = group(rows, (r) => r.userId);
      return userIds.map((id) =>
        (byUser.get(id) ?? []).map((r) => ({
          month: r.month,
          currency: r.currency.trim(),
          income: toNumber(r.income),
          expense: toNumber(r.expense),
          count: r.count,
        })),
      );
    },
  );

  private readonly transactionLoaders = new Map<
    string,
    DataLoader<number, AccountTransaction[]>
  >();

  constructor(private readonly repo: LedgerRepository) {}

  /** One loader per distinct status filter used in the request. */
  transactions(
    statuses: TransactionStatus[],
  ): DataLoader<number, AccountTransaction[]> {
    const key = [...statuses].sort().join(',');
    let loader = this.transactionLoaders.get(key);
    if (!loader) {
      loader = new DataLoader(async (accountIds) => {
        const rows = await this.repo.transactions(accountIds, statuses);
        const byAccount = group(rows, (r) => r.accountId);
        return accountIds.map((id) =>
          (byAccount.get(id) ?? []).map((r) => ({
            id: r.id,
            amount: toNumber(r.amount),
            status: r.status,
            createdAt: r.createdAt,
            counterpartyAccountId: r.counterpartyAccountId,
            parentId: r.parentId,
          })),
        );
      });
      this.transactionLoaders.set(key, loader);
    }
    return loader;
  }
}

export interface GqlContext {
  loaders: WalletLoaders;
}
