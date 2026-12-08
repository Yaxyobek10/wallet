import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';

/** NUMERIC(18, 2) holds at most 16 digits before the decimal point. */
const MAX_CENTS = 10n ** 16n - 1n;

/**
 * Validates an incoming amount and returns it as an exact decimal string with
 * two fraction digits, e.g. 12.3 -> "12.30". Amounts arrive as GraphQL Float,
 * so anything with more than two decimals is rejected instead of rounded.
 */
export function parseAmount(value: number): Prisma.Decimal {
  if (!Number.isFinite(value) || value <= 0) {
    throw invalidAmount('Amount must be a positive number');
  }
  const scaled = value * 100;
  const cents = Math.round(scaled);
  if (Math.abs(scaled - cents) > 1e-6) {
    throw invalidAmount('Amount must have at most two decimal places');
  }
  if (!Number.isSafeInteger(cents) || BigInt(cents) > MAX_CENTS) {
    throw invalidAmount('Amount is too large');
  }
  return new Prisma.Decimal(cents).dividedBy(100);
}

/** Converts a database decimal to a number for the GraphQL Float output. */
export function toNumber(
  value: Prisma.Decimal | string | number | null | undefined,
): number {
  if (value === null || value === undefined) return 0;
  return Number(new Prisma.Decimal(value).toFixed(2));
}

function invalidAmount(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'INVALID_AMOUNT' } });
}
