import type { Role } from '@anime-pizza/contracts';

/** Решение о допуске SSE-подписки на момент периодической проверки. */
export type StreamAccessRevocation =
  | 'USER_INACTIVE'
  | 'ROLE_CHANGED'
  | 'ORDER_ACCESS_REVOKED';

export interface StreamAccessDecision {
  readonly allowed: boolean;
  readonly reason?: StreamAccessRevocation;
}

export interface StreamAccessCheck {
  readonly userId: string;
  /** Роль пользователя на момент открытия потока. */
  readonly initialRole: Role;
  readonly orderId?: string;
}

/**
 * Порт периодической проверки допуска SSE-подписки:
 * пользователь активен, роль не изменилась, заказ по-прежнему принадлежит
 * клиенту / назначен курьеру. Production-реализация — PrismaStreamAccess.
 */
export interface StreamAccessPort {
  check(input: StreamAccessCheck): Promise<StreamAccessDecision>;
}
