import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { runInTransaction, type TransactionOptions } from './transaction.helper.js';

export type PrismaTransactionClient = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async inTransaction<T>(
    callback: (transaction: PrismaTransactionClient) => Promise<T>,
    options?: TransactionOptions,
  ): Promise<T> {
    return runInTransaction(this, callback, options);
  }
}
