import {
  Args,
  Context,
  Float,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import { TransactionStatus } from '../generated/prisma/enums.js';
import { toNumber } from '../common/money.js';
import { LedgerRepository } from './ledger.repository.js';
import type { GqlContext } from './wallet.loaders.js';
import {
  Account,
  AccountTransaction,
  MonthlyStat,
  Transaction,
  User,
} from './wallet.models.js';
import { WalletService } from './wallet.service.js';

@Resolver(() => User)
export class UserResolver {
  constructor(private readonly repo: LedgerRepository) {}

  @Query(() => User, {
    nullable: true,
    description: 'User by exact, case-sensitive name.',
  })
  async user(@Args('name') name: string): Promise<User | null> {
    const users = await this.repo.findUsersByName(name);
    if (users.length > 1) {
      throw new GraphQLError(`More than one user is named "${name}"`, {
        extensions: { code: 'AMBIGUOUS_USER' },
      });
    }
    return users[0] ?? null;
  }

  @ResolveField(() => [Account])
  accounts(
    @Parent() user: User,
    @Context() ctx: GqlContext,
  ): Promise<Account[]> {
    return ctx.loaders.accountsByUser.load(user.id);
  }

  @ResolveField(() => [MonthlyStat])
  monthlyStats(
    @Parent() user: User,
    @Context() ctx: GqlContext,
  ): Promise<MonthlyStat[]> {
    return ctx.loaders.monthlyStats.load(user.id);
  }
}

@Resolver(() => Account)
export class AccountResolver {
  @ResolveField(() => String)
  currency(@Parent() account: Account): string {
    // CHAR(3) comes back space-padded only if shorter; trim to be safe.
    return account.currency.trim();
  }

  @ResolveField(() => Float, {
    description: 'Sum of COMPLETED incoming minus COMPLETED outgoing.',
  })
  async balance(
    @Parent() account: Account,
    @Context() ctx: GqlContext,
  ): Promise<number> {
    const row = await ctx.loaders.balances.load(account.id);
    return toNumber(row?.balance);
  }

  @ResolveField(() => Float, {
    description: 'Balance minus outgoing holds that are still open.',
  })
  async available(
    @Parent() account: Account,
    @Context() ctx: GqlContext,
  ): Promise<number> {
    const row = await ctx.loaders.balances.load(account.id);
    return toNumber(
      new Prisma.Decimal(row?.balance ?? 0).minus(row?.held ?? 0),
    );
  }

  @ResolveField(() => [AccountTransaction], {
    description:
      'Transactions of this account, oldest first. By default only COMPLETED ones, so they add up to balance.',
  })
  transactions(
    @Parent() account: Account,
    @Context() ctx: GqlContext,
    @Args('statuses', {
      type: () => [TransactionStatus],
      defaultValue: [TransactionStatus.COMPLETED],
    })
    statuses: TransactionStatus[],
  ): Promise<AccountTransaction[]> {
    return ctx.loaders.transactions(statuses).load(account.id);
  }
}

@Resolver(() => Transaction)
export class WalletMutationResolver {
  constructor(private readonly wallet: WalletService) {}

  @Mutation(() => Transaction, { description: 'Top up an account.' })
  deposit(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount', { type: () => Float }) amount: number,
  ): Promise<Transaction> {
    return this.wallet.deposit(accountId, amount);
  }

  @Mutation(() => Transaction, {
    description: 'Withdraw from an account; fails if available is too low.',
  })
  withdraw(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount', { type: () => Float }) amount: number,
  ): Promise<Transaction> {
    return this.wallet.withdraw(accountId, amount);
  }

  @Mutation(() => Transaction, {
    description: 'Move money between two accounts in the same currency.',
  })
  transfer(
    @Args('fromAccountId', { type: () => Int }) fromAccountId: number,
    @Args('toAccountId', { type: () => Int }) toAccountId: number,
    @Args('amount', { type: () => Float }) amount: number,
  ): Promise<Transaction> {
    return this.wallet.transfer(fromAccountId, toAccountId, amount);
  }
}
