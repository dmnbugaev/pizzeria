import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@anime-pizza/contracts';
import { z } from 'zod';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../config/environment.js';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationService } from './notification.service.js';

const demoSchema = z.object({
  title: z.string().trim().min(3).max(100).default('Демонстрация Telegram-адаптера'),
  body: z.string().trim().min(3).max(1000).default('Одно доменное событие преобразовано без изменения сервиса заказов.'),
  chatId: z.string().regex(/^(@[A-Za-z0-9_]{5,32}|-?\d{1,20})$/).default('1000001'),
  requestId: z.string().uuid(),
}).strict();

@ApiTags('Уведомления')
@ApiBearerAuth()
@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly dispatcher: NotificationService,
    private readonly config: ConfigService<Environment, true>,
  ) {}
  @Get() list(@CurrentUser() user: AuthUser) { return this.notifications.list(user); }
  @Post('demo')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async demo(@CurrentUser() user: AuthUser, @Body(new ZodSchemaPipe(demoSchema)) input: z.infer<typeof demoSchema>) {
    const notification = {
      recipientId: user.id, title: input.title, body: input.body,
      dedupeKey: `adapter-demo:${input.requestId}`,
      metadata: { telegramChatId: input.chatId },
    };
    const [inApp, telegram] = await Promise.all([
      this.dispatcher.send({ ...notification, channel: 'IN_APP' }),
      this.dispatcher.send({ ...notification, channel: 'TELEGRAM' }),
    ]);
    return {
      mode: this.config.get('TELEGRAM_MODE', { infer: true }),
      original: { interface: 'NotificationProvider', ...notification },
      transformed: {
        interface: 'TelegramModule.sendMessage', chat_id: input.chatId,
        text: `<b>${input.title}</b>\n${input.body}`, parse_mode: 'HTML',
      },
      results: { inApp, telegram },
    };
  }
  @Post(':id/read') read(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.notifications.read(user, id); }
}
