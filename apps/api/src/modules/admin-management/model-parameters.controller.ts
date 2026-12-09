import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@anime-pizza/contracts';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { patchModelParametersSchema, type PatchModelParametersInput } from './admin-management.schemas.js';
import { ModelParametersService } from './model-parameters.service.js';

@ApiTags('Администрирование параметров модели')
@ApiBearerAuth()
@Controller('admin-management/model-parameters')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class ModelParametersController {
  constructor(private readonly modelParameters: ModelParametersService) {}

  @Get()
  listConfigurations() {
    return this.modelParameters.listConfigurations();
  }

  @Get(':code')
  getConfiguration(@Param('code') code: string) {
    return this.modelParameters.getConfiguration(code);
  }

  /** Создаёт новую версию-снимок параметров; история версий не изменяется. */
  @Patch(':code')
  createVersionSnapshot(
    @CurrentUser() user: AuthUser,
    @Param('code') code: string,
    @Body(new ZodSchemaPipe(patchModelParametersSchema)) input: PatchModelParametersInput,
  ) {
    return this.modelParameters.createVersionSnapshot(code, input, user);
  }
}
