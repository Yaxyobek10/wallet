import {
  Field,
  Float,
  ID,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import { TransactionStatus } from '../generated/prisma/enums.js';

registerEnumType(TransactionStatus, { name: 'TransactionStatus' });

@ObjectType({
  description:
    'A transaction as seen from one account: incoming is positive, outgoing negative.',
})
export class AccountTransaction {
  @Field(() => ID)
  id!: number;

  @Field(() => Float)
  amount!: number;

  @Field(() => TransactionStatus)
  status!: TransactionStatus;

  @Field()
  createdAt!: Date;

  @Field(() => Int, {
    nullable: true,
    description: 'The other account; null for deposits and withdrawals.',
  })
  counterpartyAccountId!: number | null;

  @Field(() => Int, { nullable: true })
  parentId!: number | null;
}

@ObjectType()
export class Account {
  @Field(() => ID)
  id!: number;

  @Field()
  currency!: string;

  userId!: number;
}

@ObjectType({
  description:
    'Income and expense of one user in one calendar month (UTC) and one currency.',
})
export class MonthlyStat {
  @Field({ description: 'YYYY-MM, UTC' })
  month!: string;

  @Field()
  currency!: string;

  @Field(() => Float)
  income!: number;

  @Field(() => Float)
  expense!: number;

  @Field(() => Int)
  count!: number;
}

@ObjectType()
export class User {
  @Field(() => ID)
  id!: number;

  @Field()
  name!: string;
}

@ObjectType({ description: 'A ledger entry created by a mutation.' })
export class Transaction {
  @Field(() => ID)
  id!: number;

  @Field(() => Int, { nullable: true })
  accountFromId!: number | null;

  @Field(() => Int, { nullable: true })
  accountToId!: number | null;

  @Field(() => Float)
  amount!: number;

  @Field(() => TransactionStatus)
  status!: TransactionStatus;

  @Field()
  createdAt!: Date;
}
