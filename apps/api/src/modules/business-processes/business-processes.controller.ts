import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthUser } from '@anime-pizza/contracts';
import { CurrentUser } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { BusinessProcessesService } from './business-processes.service.js';

@ApiTags('Бизнес-процессы')
@Controller('processes')
export class BusinessProcessesController {
  constructor(private readonly processes: BusinessProcessesService) {}
  @Get() list() { return this.processes.list(); }
  @Get('events') @UseGuards(JwtAuthGuard) events(@CurrentUser() user: AuthUser, @Query('orderId') orderId: string) {
    return this.processes.events(user, orderId);
  }
  @Get(':id') get(@Param('id') id: string) { return this.processes.get(id); }
  @Get(':id/xml') @ApiProduces('application/xml') async xml(@Param('id') id: string, @Res() response: Response) {
    response.type('application/xml').send(await this.processes.xml(id));
  }
}
