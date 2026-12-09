import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { PrismaService } from './infrastructure/prisma/prisma.service.js';

@ApiTags('Состояние системы')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOkResponse({ description: 'API запущено и принимает запросы.' })
  check(): { status: string; timestamp: string } {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  @ApiOkResponse({ description: 'API и PostgreSQL готовы.' })
  @ApiServiceUnavailableResponse({ description: 'PostgreSQL недоступен.' })
  async ready(): Promise<{ status: string; database: string }> {
    await this.prisma.$queryRaw`SELECT 1 AS value`;
    return { status: 'ok', database: 'up' };
  }
}
