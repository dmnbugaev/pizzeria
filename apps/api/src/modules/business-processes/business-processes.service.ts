import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Injectable, NotFoundException } from '@nestjs/common';
import { BPMN_ELEMENT_MAPPINGS, BPMN_PROCESS_DEFINITIONS } from './definitions.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { AuthUser } from '@anime-pizza/contracts';
import { OrdersService } from '../orders/orders.service.js';

@Injectable()
export class BusinessProcessesService {
  constructor(private readonly prisma: PrismaService, private readonly orders: OrdersService) {}
  list() {
    return BPMN_PROCESS_DEFINITIONS.map((definition) => ({
      ...definition,
      id: definition.key,
      elements: BPMN_ELEMENT_MAPPINGS[definition.key] ?? [],
    }));
  }
  get(key: string) {
    const definition = this.list().find((item) => item.key === key);
    if (!definition) throw new NotFoundException('Бизнес-процесс не найден.');
    return definition;
  }
  async events(user: AuthUser, orderId: string) {
    await this.orders.get(user, orderId);
    return this.prisma.processExecutionEvent.findMany({ where: { orderId }, orderBy: [{ sequenceNo: 'asc' }, { createdAt: 'asc' }] });
  }
  async xml(key: string): Promise<string> {
    const definition = this.get(key);
    const roots = [process.cwd(), resolve(process.cwd(), '../..'), resolve(process.cwd(), 'apps/api')];
    for (const root of roots) {
      const path = resolve(root, definition.fileName);
      if (existsSync(path)) return readFile(path, 'utf8');
    }
    throw new NotFoundException('BPMN XML-файл не найден.');
  }
}
