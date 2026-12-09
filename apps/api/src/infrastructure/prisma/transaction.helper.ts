import { Prisma, PrismaClient } from '@prisma/client';

export type TransactionClient = Prisma.TransactionClient;

export interface TransactionOptions {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
}

export async function runInTransaction<T>(
  prisma: PrismaClient,
  callback: (transaction: TransactionClient) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  if (options === undefined) {
    return prisma.$transaction(callback);
  }

  return prisma.$transaction(callback, options);
}
