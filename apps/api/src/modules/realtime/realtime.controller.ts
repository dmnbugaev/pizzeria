import { Controller, Headers, Param, Sse, UseGuards } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import type { AuthUser } from '@anime-pizza/contracts';
import type { Observable } from 'rxjs';
import { CurrentUser } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { OrdersService } from '../orders/orders.service.js';
import { extractBearerToken } from './jwt-expiry.js';
import { RealtimeService } from './realtime.service.js';

@Controller()
export class RealtimeController {
  constructor(
    private readonly realtime: RealtimeService,
    private readonly orders: OrdersService,
  ) {}

  @Sse('events')
  @UseGuards(JwtAuthGuard)
  events(
    @CurrentUser() user: AuthUser,
    @Headers('authorization') authorization?: string,
  ): Observable<MessageEvent> {
    return this.realtime.stream(user, { accessToken: extractBearerToken(authorization) });
  }

  @Sse('orders/:id/events')
  @UseGuards(JwtAuthGuard)
  async orderEvents(
    @CurrentUser() user: AuthUser,
    @Param('id') orderId: string,
    @Headers('authorization') authorization?: string,
  ): Promise<Observable<MessageEvent>> {
    // Первичная проверка доступа к заказу — при открытии потока;
    // далее доступ перепроверяется периодически внутри потока.
    await this.orders.get(user, orderId);
    const accessToken = extractBearerToken(authorization);
    return this.realtime.stream(user, {
      orderId,
      ...(accessToken !== undefined ? { accessToken } : {}),
    });
  }
}
